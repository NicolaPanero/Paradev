import { randomUUID } from "node:crypto";
import {
	FORK_BOT_LIMITS,
	FORK_BOT_PROFILES,
	type ForkBotSettings,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
	forkBotEvents,
	forkBotQuestions,
	forkBots,
} from "../../../db/fork-schema";
import {
	forkAllowClaude,
	forkClaudeAccessState,
	forkForgetClaude,
} from "../../../fork-bots/fork-bot-claude-access";
import {
	forkBotHome,
	forkBotProjects,
	forkLeaveBotHome,
	forkReadBotMemory,
	forkRefreshBotHome,
	forkWriteBotMemory,
} from "../../../fork-bots/fork-bot-home";
import { forkBotsOfHost } from "../../../fork-bots/fork-bot-host";
import {
	forkDecide,
	forkReopenRequest,
	forkResumeBotChats,
	forkStopBot,
} from "../../../fork-bots/fork-bot-policy";
import {
	FORK_BOT_DECLINED,
	forkBotAnswer,
	forkBotIdentityKey,
} from "../../../fork-bots/fork-bot-prompts";
import {
	type ForkBotRow,
	forkBotIsSpent,
	forkBotOfHome,
	forkBotRow,
	forkBotRows,
	forkBotRules,
	forkBotWorkRows,
	forkDropBotEvents,
	forkOpenBotQuestions,
	forkQueueBotEvent,
	forkSaveBot,
	forkSaveBotEvents,
} from "../../../fork-bots/fork-bot-store";
import {
	forkBotDetail,
	forkBotViews,
	forkBotWorkViews,
} from "../../../fork-bots/fork-bot-view";
import { forkSaveAutomationOptions } from "../../../fork-integrations/fork-automation-engine";
import { forkCheckChatAgents } from "../../../fork-integrations/fork-check-agents";
import type { HostServiceContext } from "../../../types";
import { updateLocalWorkspace } from "../../../workspaces/local-workspace-store";
import { localClaudeTokenInput } from "../usage/local-claude-token";
import {
	forkFlowAgentSchema,
	forkLocalAutomationProcedure as local,
} from "./fork-flow-procedures";

const TITLE_CHARS = 120;
const OPEN_QUESTIONS = 10;
const PAST_WORK = 20;

const { wakes, work } = FORK_BOT_LIMITS;
const longText = z.string().trim().min(1).max(20_000);
const settings = z.object({
	profile: z.enum(FORK_BOT_PROFILES).optional(),
	confirmFullAccess: z.literal(true).optional(),
	readOnlyProjects: z.array(z.string().uuid()).max(100).optional(),
	maxDelegations: z.number().int().min(1).max(100).optional(),
	maxRequests: z.number().int().min(1).max(10000).optional(),
	maxMinutes: z.number().int().min(1).max(1440).optional(),
	name: z
		.string()
		.trim()
		.min(1)
		.max(60)
		.regex(/^[^\r\n]+$/),
	face: z.string().min(1).max(200),
	role: longText,
	agent: forkFlowAgentSchema,
	worker: forkFlowAgentSchema.nullable(),
	projectIds: z.array(z.string().uuid()).max(100),
	language: z.string().trim().min(1).max(100).nullable(),
	maxWakes: z.number().int().min(wakes.min).max(wakes.max),
	maxWork: z.number().int().min(work.min).max(work.max),
}) satisfies z.ZodType<ForkBotSettings>;
const id = z.object({ id: z.string().uuid() });
/** The folder of a Claude account, or null for the default one. */
const claude = z.object({ account: z.string().min(1).max(500).nullable() });
/** The commands of a bot know it by the workspace they run in. */
const home = z.object({ workspaceId: z.string().min(1).max(200) });

function fail(
	code: "BAD_REQUEST" | "CONFLICT" | "NOT_FOUND" | "PRECONDITION_FAILED",
	message: string,
): never {
	throw new TRPCError({ code, message });
}

function hostBots() {
	return (
		forkBotsOfHost() ??
		fail(
			"PRECONDITION_FAILED",
			"Paradev is still starting. Try again in a moment.",
		)
	);
}

const ownBot = (ctx: HostServiceContext, botId: string): ForkBotRow =>
	forkBotRow(ctx, botId) ?? fail("NOT_FOUND", "Bot not found");

const botOf = (ctx: HostServiceContext, workspaceId: string): ForkBotRow =>
	forkBotOfHome(ctx, workspaceId) ??
	fail(
		"BAD_REQUEST",
		"This workspace is not the home of a bot. Only a bot can use this command.",
	);

function checkProjects(ctx: HostServiceContext, ids: string[]): void {
	if (forkBotProjects(ctx, ids).length !== new Set(ids).size)
		fail("NOT_FOUND", "Project not found");
}

/** The bot does not wait for the time of its next try. */
function tryNow(ctx: HostServiceContext, botId: string): void {
	forkSaveBot(ctx, botId, { retryAt: null });
	forkBotsOfHost()?.advance(botId);
}

/** Queues something the user did. It goes to the bot at once, also when paused. */
function tell(
	ctx: HostServiceContext,
	botId: string,
	event: { source: "message" | "answer"; title: string; text: string },
): void {
	forkQueueBotEvent(ctx, botId, { ...event, manual: true }, Date.now());
	tryNow(ctx, botId);
}

const firstLine = (text: string) =>
	text.trim().split("\n", 1)[0]?.slice(0, TITLE_CHARS) ?? "";

export const forkBotProcedures = {
	botStop: local.input(id).mutation(async ({ ctx, input }) => {
		await forkStopBot(ctx, ownBot(ctx, input.id));
		return { ok: true };
	}),
	botStopAll: local.mutation(async ({ ctx }) => {
		await Promise.all(forkBotRows(ctx).map((bot) => forkStopBot(ctx, bot)));
		return { ok: true };
	}),
	botDecision: local
		.input(id.extend({ requestId: z.string().uuid(), approve: z.boolean() }))
		.mutation(async ({ ctx, input }) => {
			const bot = ownBot(ctx, input.id);
			const engine = hostBots();
			const proposal = forkDecide(ctx, bot, input.requestId, input.approve);
			const { projectId, title, prompt, generation } = proposal;
			if (input.approve)
				await engine
					.delegate(bot.id, {
						projectId,
						title,
						prompt,
						approvedGeneration: generation,
					})
					.catch((error) => {
						const now = forkBotRow(ctx, bot.id);
						if (now) forkReopenRequest(ctx, now, proposal.id);
						throw error;
					});
			else
				tell(ctx, bot.id, {
					source: "answer",
					title,
					text: FORK_BOT_DECLINED,
				});
			return { ok: true };
		}),
	botList: local.query(({ ctx }) => forkBotViews(ctx, forkBotRows(ctx))),
	botGet: local
		.input(id)
		.query(({ ctx, input }) => forkBotDetail(ctx, ownBot(ctx, input.id))),
	botCreate: local
		.input(settings)
		.mutation(async ({ ctx, input: { confirmFullAccess, ...input } }) => {
			if (input.profile === "full" && !confirmFullAccess)
				fail("BAD_REQUEST", "Confirm full access first");
			if (forkBotRows(ctx).length >= FORK_BOT_LIMITS.bots)
				fail("BAD_REQUEST", `At most ${FORK_BOT_LIMITS.bots} bots per host`);
			checkProjects(ctx, input.projectIds);
			await forkCheckChatAgents(ctx, [input.agent, input.worker]);
			const now = Date.now();
			const bot = {
				...input,
				id: randomUUID(),
				scope: ctx.organizationId,
				createdAt: now,
				updatedAt: now,
			};
			ctx.db.insert(forkBots).values(bot).run();
			try {
				await forkBotHome(ctx, ownBot(ctx, bot.id));
			} catch (error) {
				ctx.db.delete(forkBots).where(eq(forkBots.id, bot.id)).run();
				throw error;
			}
			return { id: bot.id };
		}),
	botUpdate: local
		.input(settings.extend(id.shape))
		.mutation(
			async ({ ctx, input: { id: botId, confirmFullAccess, ...input } }) => {
				const bot = ownBot(ctx, botId);
				checkProjects(ctx, input.projectIds);
				await forkCheckChatAgents(ctx, [input.agent, input.worker]);
				const current = ownBot(ctx, botId);
				if ((input.profile ?? current.profile) === "full" && !confirmFullAccess)
					fail("BAD_REQUEST", "Confirm full access first");
				const policyChanged =
					JSON.stringify([
						current.profile,
						current.projectIds,
						current.readOnlyProjects,
						current.agent,
						current.worker,
					]) !==
					JSON.stringify([
						input.profile ?? current.profile,
						input.projectIds,
						input.readOnlyProjects ?? current.readOnlyProjects,
						input.agent,
						input.worker,
					]);
				const closing = policyChanged
					? forkStopBot(ctx, current, false)
					: undefined;
				forkSaveBot(ctx, botId, {
					...input,
					...(forkBotIdentityKey(bot) === forkBotIdentityKey(input)
						? {}
						: { freshChat: true }),
				});
				await closing;
				const updated = ownBot(ctx, botId);
				forkRefreshBotHome(ctx, updated);
				const now = Date.now();
				if (forkBotIsSpent(current, now) && !forkBotIsSpent(updated, now))
					forkResumeBotChats(ctx, updated);
				if (bot.workspaceId && bot.name !== input.name)
					updateLocalWorkspace(ctx, bot.workspaceId, { name: input.name });
				forkBotsOfHost()?.advance(botId);
				return { ok: true };
			},
		),

	botDelete: local.input(id).mutation(async ({ ctx, input }) => {
		const bot = ownBot(ctx, input.id);
		await forkStopBot(ctx, bot);
		for (const rule of forkBotRules(ctx))
			if (rule.botId === bot.id)
				forkSaveAutomationOptions(ctx, rule.id, {
					pausedReason: `${bot.name} was deleted. Choose another bot.`,
				});
		ctx.db.delete(forkBots).where(eq(forkBots.id, bot.id)).run();
		if (bot.workspaceId) await forkLeaveBotHome(ctx, bot.workspaceId);
		return { ok: true };
	}),
	/** Whether the protected bots of this computer can use a Claude account. */
	botClaudeAccess: local.input(claude).query(async ({ input }) => ({
		state: await forkClaudeAccessState(input.account),
	})),
	botAllowClaude: local
		.input(claude.extend({ token: localClaudeTokenInput.shape.token }))
		.mutation(async ({ ctx, input }) => {
			if (!(await forkAllowClaude(input.account, input.token)))
				fail(
					"PRECONDITION_FAILED",
					"This Claude account is signed out. Sign in first.",
				);
			for (const { id, retryAt } of forkBotRows(ctx))
				if (retryAt !== null) tryNow(ctx, id);
			return { ok: true };
		}),
	botForgetClaude: local.input(claude).mutation(async ({ input }) => {
		await forkForgetClaude(input.account);
		return { ok: true };
	}),
	/** `backlog` says what to do with the events that came while it was paused. */
	botPause: local
		.input(
			id.extend({
				paused: z.boolean(),
				backlog: z.enum(["run", "skip"]).default("run"),
			}),
		)
		.mutation(({ ctx, input }) => {
			const bot = ownBot(ctx, input.id);
			if (!input.paused && input.backlog === "skip")
				forkDropBotEvents(ctx, { botId: bot.id }, Date.now());
			forkSaveBot(ctx, bot.id, {
				paused: input.paused,
				...(!input.paused ? { stopped: false } : {}),
				pausedReason: null,
				failures: 0,
				retryAt: null,
			});
			forkBotsOfHost()?.advance(bot.id);
			return { ok: true };
		}),
	botMessage: local
		.input(id.extend({ text: longText }))
		.mutation(({ ctx, input }) => {
			tell(ctx, ownBot(ctx, input.id).id, {
				source: "message",
				title: firstLine(input.text),
				text: input.text,
			});
			return { ok: true };
		}),
	botOpenChat: local
		.input(id)
		.mutation(({ ctx, input }) => hostBots().open(ownBot(ctx, input.id).id)),
	/** The next event starts a new chat, with a note about this one. */
	botNewChat: local.input(id).mutation(({ ctx, input }) => {
		const bot = ownBot(ctx, input.id);
		forkSaveBot(ctx, bot.id, { freshChat: true });
		forkBotsOfHost()?.advance(bot.id);
		return { ok: true };
	}),
	/** Null closes the question without an answer. */
	botAnswer: local
		.input(
			z.object({
				questionId: z.string().uuid(),
				answer: longText.nullable(),
			}),
		)
		.mutation(({ ctx, input: { questionId, answer } }) => {
			const asked = ctx.db
				.select()
				.from(forkBotQuestions)
				.where(eq(forkBotQuestions.id, questionId))
				.get();
			const bot = asked && forkBotRow(ctx, asked.botId);
			if (!asked || !bot) return fail("NOT_FOUND", "Question not found");
			const answered = ctx.db
				.update(forkBotQuestions)
				.set({
					state: answer === null ? "closed" : "answered",
					answer,
					updatedAt: Date.now(),
				})
				.where(
					and(
						eq(forkBotQuestions.id, questionId),
						eq(forkBotQuestions.state, "open"),
					),
				)
				.run();
			if (answered.changes === 0)
				fail("CONFLICT", "This question is already closed");
			if (answer !== null)
				tell(ctx, bot.id, {
					source: "answer",
					title: firstLine(asked.question),
					text: forkBotAnswer(asked.question, answer),
				});
			return { ok: true };
		}),
	botEventAction: local
		.input(
			z.object({
				eventId: z.string().uuid(),
				action: z.enum(["retry", "cancel", "dismiss"]),
			}),
		)
		.mutation(({ ctx, input: { eventId, action } }) => {
			const event = ctx.db
				.select()
				.from(forkBotEvents)
				.where(eq(forkBotEvents.id, eventId))
				.get();
			const bot = event && forkBotRow(ctx, event.botId);
			if (!event || !bot) return fail("NOT_FOUND", "Event not found");
			const from = { retry: "failed", cancel: "queued", dismiss: "failed" };
			if (event.state !== from[action])
				fail("CONFLICT", "This event changed in the meantime");
			if (action !== "retry") {
				forkSaveBotEvents(ctx, [event], { state: "cancelled" }, Date.now());
				return { ok: true };
			}
			forkSaveBotEvents(
				ctx,
				[event],
				{
					state: "queued",
					manual: true,
					tries: 0,
					deliveredAt: null,
					error: null,
				},
				Date.now(),
			);
			tryNow(ctx, bot.id);
			return { ok: true };
		}),
	/** Null while the bot has no folder. */
	botMemory: local
		.input(id)
		.query(({ ctx, input }) => forkReadBotMemory(ctx, ownBot(ctx, input.id))),
	botSaveMemory: local
		.input(
			id.extend({
				text: z.string().max(200_000),
				revision: z.string().min(1).max(100),
			}),
		)
		.mutation(
			({ ctx, input }) =>
				forkWriteBotMemory(
					ctx,
					ownBot(ctx, input.id),
					input.text,
					input.revision,
				) ??
				fail(
					"CONFLICT",
					"The bot changed its memory in the meantime. Read it again before you save.",
				),
		),

	botDelegate: local
		.input(
			home.extend({
				projectId: z.string().uuid(),
				title: z.string().trim().min(1).max(200),
				prompt: longText,
				branch: z.string().trim().min(1).max(250).optional(),
			}),
		)
		.mutation(async ({ ctx, input: { workspaceId, ...request } }) => {
			const bot = botOf(ctx, workspaceId);
			const row = await hostBots().delegate(bot.id, request);
			return forkBotWorkViews(ctx, [row])[0] ?? null;
		}),
	botFollowUp: local
		.input(home.extend({ workId: z.string().uuid(), prompt: longText }))
		.mutation(async ({ ctx, input }) => {
			const bot = botOf(ctx, input.workspaceId);
			const row = await hostBots().followUp(bot.id, input.workId, input.prompt);
			return forkBotWorkViews(ctx, [row])[0] ?? null;
		}),
	botOwnWork: local.input(home).query(({ ctx, input }) => {
		const bot = botOf(ctx, input.workspaceId);
		return forkBotWorkViews(ctx, [
			...forkBotWorkRows(ctx, bot.id, { open: true }),
			...forkBotWorkRows(ctx, bot.id, { open: false }).slice(0, PAST_WORK),
		]);
	}),
	botAsk: local
		.input(
			home.extend({
				question: z.string().trim().min(1).max(4000),
				options: z
					.array(z.string().trim().min(1).max(200))
					.max(FORK_BOT_LIMITS.options)
					.default([]),
			}),
		)
		.mutation(({ ctx, input }) => {
			const bot = botOf(ctx, input.workspaceId);
			if (forkOpenBotQuestions(ctx, bot.id).length >= OPEN_QUESTIONS)
				fail(
					"CONFLICT",
					`${OPEN_QUESTIONS} questions already wait for the user. Close those that are no longer needed.`,
				);
			const now = Date.now();
			const question = {
				id: randomUUID(),
				botId: bot.id,
				question: input.question,
				options: input.options,
				state: "open" as const,
				createdAt: now,
				updatedAt: now,
			};
			ctx.db.insert(forkBotQuestions).values(question).run();
			return { id: question.id };
		}),
	botCloseQuestion: local
		.input(home.extend({ questionId: z.string().uuid() }))
		.mutation(({ ctx, input }) => {
			const bot = botOf(ctx, input.workspaceId);
			const closed = ctx.db
				.update(forkBotQuestions)
				.set({ state: "closed", updatedAt: Date.now() })
				.where(
					and(
						eq(forkBotQuestions.id, input.questionId),
						eq(forkBotQuestions.botId, bot.id),
						eq(forkBotQuestions.state, "open"),
					),
				)
				.run();
			if (closed.changes === 0) fail("NOT_FOUND", "This question is not open");
			return { ok: true };
		}),
};
