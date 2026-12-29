import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, count, desc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { forkBotApprovals, forkBotWork } from "../db/fork-schema";
import {
	forkCloseChat,
	forkReadBotChat,
	forkReadWorkChat,
} from "./fork-bot-chat";
import type { ForkBotEngineCtx } from "./fork-bot-deps";
import { forkSweepBotProfiles } from "./fork-bot-profiles";
import {
	type ForkBotCtx,
	type ForkBotRow,
	forkBotEventsIn,
	forkBotRow,
	forkBotWorkRows,
	forkSaveBot,
	forkSaveBotEvents,
	forkSaveBotWork,
} from "./fork-bot-store";

const isWorkProject = (bot: ForkBotRow, projectId: string) =>
	bot.profile !== "observer" &&
	bot.projectIds.includes(projectId) &&
	!bot.readOnlyProjects.includes(projectId);

export function forkCanDelegate(bot: ForkBotRow, projectId: string) {
	return !bot.paused && !bot.stopped && isWorkProject(bot, projectId);
}

export function forkCheckWorkProject(bot: ForkBotRow, projectId: string) {
	if (!isWorkProject(bot, projectId))
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: `${bot.name} cannot work in this project. The user can add it in the settings of the bot.`,
		});
}

export function forkRequireCurrent(
	ctx: ForkBotCtx,
	bot: ForkBotRow,
	projectId?: string,
) {
	const now = forkBotRow(ctx, bot.id);
	if (
		!now ||
		now.stopped ||
		now.generation !== bot.generation ||
		(projectId && !forkCanDelegate(now, projectId))
	)
		throw new TRPCError({
			code: "CONFLICT",
			message: "Bot permissions changed. Check the settings.",
		});
	return now;
}

export function forkCheckDailyWork(
	ctx: ForkBotCtx,
	bot: ForkBotRow,
	now: number,
) {
	const start = new Date(now).setHours(0, 0, 0, 0);
	const total = ctx.db
		.select({ value: count() })
		.from(forkBotWork)
		.where(
			and(eq(forkBotWork.botId, bot.id), gte(forkBotWork.createdAt, start)),
		)
		.get();
	if ((total?.value ?? 0) >= bot.maxDelegations)
		throw new TRPCError({
			code: "CONFLICT",
			message: "Daily workspace limit reached",
		});
}

const request = z
	.object({
		delegate: z
			.object({
				projectId: z.string().uuid(),
				title: z.string().trim().min(1).max(200),
				prompt: z.string().trim().min(1).max(20_000),
			})
			.strict(),
	})
	.strict();

export function forkWorkProposal(reply: string) {
	const line = reply.trim().split("\n").at(-1);
	if (!line?.startsWith("{")) return;
	try {
		return request.safeParse(JSON.parse(line)).data?.delegate;
	} catch {
		return;
	}
}
type Proposal = NonNullable<ReturnType<typeof forkWorkProposal>>;

/** The reply without the request for a workspace, which the user sees on its own. */
export function forkReplyForUser(reply: string): string {
	const proposal = forkWorkProposal(reply);
	if (!proposal) return reply;
	const text = reply.trim();
	return text.slice(0, text.lastIndexOf("\n") + 1).trim() || proposal.title;
}

function pending(bot: ForkBotRow) {
	return and(
		eq(forkBotApprovals.botId, bot.id),
		eq(forkBotApprovals.generation, bot.generation),
		eq(forkBotApprovals.state, "pending"),
	);
}
export function forkPending(ctx: ForkBotCtx, bot: ForkBotRow) {
	return ctx.db
		.select()
		.from(forkBotApprovals)
		.where(pending(bot))
		.orderBy(desc(forkBotApprovals.createdAt))
		.all();
}
export function forkPropose(
	ctx: ForkBotCtx,
	bot: ForkBotRow,
	proposal: Proposal,
	now: number,
) {
	forkCheckWorkProject(bot, proposal.projectId);
	if (forkPending(ctx, bot).length >= 10)
		throw new TRPCError({
			code: "CONFLICT",
			message: "Too many requests wait for a decision",
		});
	ctx.db
		.insert(forkBotApprovals)
		.values({
			...proposal,
			id: randomUUID(),
			botId: bot.id,
			generation: bot.generation,
			state: "pending",
			createdAt: now,
			updatedAt: now,
		})
		.run();
}
export function forkDecide(
	ctx: ForkBotCtx,
	bot: ForkBotRow,
	id: string,
	approved: boolean,
) {
	const item = forkPending(ctx, bot).find((value) => value.id === id);
	if (!item || (approved && !forkCanDelegate(bot, item.projectId)))
		throw new TRPCError({
			code: "CONFLICT",
			message: "The request is no longer available",
		});
	const changed = ctx.db
		.update(forkBotApprovals)
		.set({ state: approved ? "approved" : "denied", updatedAt: Date.now() })
		.where(and(eq(forkBotApprovals.id, id), pending(bot)))
		.run();
	if (!changed.changes)
		throw new TRPCError({ code: "CONFLICT", message: "Already answered" });
	return item;
}

/** The work of an approved request did not start: the user can decide again. */
export function forkReopenRequest(
	ctx: ForkBotCtx,
	bot: ForkBotRow,
	id: string,
) {
	ctx.db
		.update(forkBotApprovals)
		.set({ state: "pending", updatedAt: Date.now() })
		.where(
			and(
				eq(forkBotApprovals.id, id),
				eq(forkBotApprovals.generation, bot.generation),
				eq(forkBotApprovals.state, "approved"),
			),
		)
		.run();
}

/** Goes on with the chats of the bot that wait for a limit. */
export function forkResumeBotChats(ctx: ForkBotEngineCtx, bot: ForkBotRow) {
	const chats = [
		forkReadBotChat(ctx, bot),
		...forkBotWorkRows(ctx, bot.id, { open: true }).map((work) =>
			forkReadWorkChat(ctx, work),
		),
	];
	for (const chat of chats)
		if (chat?.status === "limited")
			ctx.runtime.chat?.().commands.respondToUsageLimit({
				commandId: randomUUID(),
				sessionId: chat.sessionId,
				action: "resume",
			});
}

export async function forkStopBot(
	ctx: ForkBotEngineCtx,
	bot: ForkBotRow,
	stop = true,
) {
	const now = Date.now();
	forkSaveBot(ctx, bot.id, {
		generation: bot.generation + 1,
		stopped: stop || bot.stopped,
		paused: stop || bot.paused,
		freshChat: true,
		handover: null,
		handoverAt: null,
		sessionId: null,
		terminalId: null,
		retryAt: null,
	});
	ctx.db
		.update(forkBotApprovals)
		.set({ state: "cancelled", updatedAt: now })
		.where(pending(bot))
		.run();
	forkSaveBotEvents(
		ctx,
		forkBotEventsIn(ctx, bot.id, "delivered"),
		{ state: "cancelled" },
		now,
	);
	const ids = new Set<string>();
	if (bot.sessionId) ids.add(bot.sessionId);
	for (const work of forkBotWorkRows(ctx, bot.id)) {
		if (work.sessionId) ids.add(work.sessionId);
		const active = forkReadWorkChat(ctx, work);
		if (active) ids.add(active.sessionId);
		if (work.state !== "closed" || work.sessionId || work.terminalId)
			forkSaveBotWork(
				ctx,
				work.id,
				{
					sessionId: null,
					terminalId: null,
					...(["working", "starting", "limited", "needs_input"].includes(
						work.state,
					)
						? { state: "closed" as const }
						: {}),
				},
				now,
			);
	}
	const runtime = ctx.runtime.chat?.();
	if (bot.workspaceId)
		for (const chat of runtime?.sessions.listByScope(bot.workspaceId) ?? [])
			if (!chat.closedAt) ids.add(chat.sessionId);
	await Promise.all([...ids].map((id) => forkCloseChat(ctx, id)));
	await forkSweepBotProfiles(ctx.db, bot.scope);
}
