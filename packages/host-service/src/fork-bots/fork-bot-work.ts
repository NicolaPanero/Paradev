import { randomUUID } from "node:crypto";
import type { ForkBotWorkState } from "@superset/shared/fork-integrations";
import { normalizeWorkspaceTag } from "@superset/shared/workspace-tags";
import { TRPCError } from "@trpc/server";
import { forkBotWork } from "../db/fork-schema";
import { forkAutomationSlug } from "../fork-integrations/fork-automation-workspace";
import { getLocalWorkspace } from "../workspaces/local-workspace-store";
import {
	type ForkBotChatState,
	forkAwaitsOwnWork,
	forkCloseChat,
	forkOpenBotChat,
	forkReadWorkChat,
	forkResumeAtReset,
} from "./fork-bot-chat";
import type { ForkBotDeps, ForkBotEngineCtx } from "./fork-bot-deps";
import { NEW_TURN_MS, REPORT_CHARS } from "./fork-bot-limits";
import {
	forkCanDelegate,
	forkCheckDailyWork,
	forkCheckWorkProject,
	forkRequireCurrent,
} from "./fork-bot-policy";
import {
	type ForkBotWorkEnd,
	forkBotWorkNews,
	forkBotWorkPrompt,
} from "./fork-bot-prompts";
import {
	type ForkBotRow,
	type ForkBotWorkRow,
	forkBotRow,
	forkBotWorkRows,
	forkQueueBotEvent,
	forkSaveBotWork,
} from "./fork-bot-store";
import { type ForkBotTurnEnd, forkBotTurnEnd } from "./fork-bot-turn";

export interface ForkBotWorkRequest {
	projectId: string;
	title: string;
	prompt: string;
	branch?: string;
	approvedGeneration?: number;
}

const messageOf = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

function refuse(
	code: "BAD_REQUEST" | "NOT_FOUND" | "CONFLICT",
	message: string,
): never {
	throw new TRPCError({ code, message });
}

export function forkRequiredBot(
	ctx: ForkBotEngineCtx,
	botId: string,
): ForkBotRow {
	return forkBotRow(ctx, botId) ?? refuse("NOT_FOUND", "Bot not found");
}

/** The work that bots give to other agents, each in a workspace of its own. */
export function createForkBotWork(ctx: ForkBotEngineCtx, deps: ForkBotDeps) {
	/** When an agent was last seen waiting for something it started, by work. */
	const waited = new Map<string, number>();

	const workOf = (botId: string, workId: string): ForkBotWorkRow =>
		forkBotWorkRows(ctx, botId).find((work) => work.id === workId) ??
		refuse("NOT_FOUND", "This work is not there");

	const checkCapacity = (bot: ForkBotRow) => {
		if (forkBotWorkRows(ctx, bot.id, { open: true }).length >= bot.maxWork)
			refuse(
				"CONFLICT",
				`${bot.maxWork} agents already work for ${bot.name}. Wait until one of them finishes.`,
			);
	};

	const placeOf = (work: ForkBotWorkRow) => {
		const place =
			work.workspaceId && getLocalWorkspace(ctx.db, work.workspaceId);
		return place && !place.archivedAt ? place : null;
	};

	const finish = (
		bot: ForkBotRow,
		work: ForkBotWorkRow,
		state: ForkBotWorkState,
		end: ForkBotWorkEnd,
		message: string | null,
	) => {
		const now = deps.now();
		const summary = message?.slice(0, REPORT_CHARS) ?? null;
		forkSaveBotWork(ctx, work.id, { state, summary }, now);
		forkQueueBotEvent(
			ctx,
			bot.id,
			{
				source: "work",
				title: work.title,
				...forkBotWorkNews(
					work,
					deps.project(work.projectId)?.name ?? work.projectId,
					end,
					summary,
				),
			},
			now,
		);
	};

	/** The agent can still write: it goes on when what it started ends. */
	const goesOn = (
		work: ForkBotWorkRow,
		chat: ForkBotChatState | null,
		{ kind, turn }: ForkBotTurnEnd,
	): boolean => {
		if (!chat || kind !== "done") return false;
		const now = deps.now();
		if (forkAwaitsOwnWork(chat, now)) {
			waited.set(work.id, now);
			return true;
		}
		const at = waited.get(work.id);
		if (at !== undefined && (turn?.endedAt ?? 0) < at && now - at < NEW_TURN_MS)
			return true;
		waited.delete(work.id);
		return false;
	};

	const followOne = (bot: ForkBotRow, work: ForkBotWorkRow) => {
		if (work.state === "starting") {
			if (work.createdAt < deps.startedAt)
				finish(bot, work, "failed", "cut_off", null);
			return;
		}
		if (
			!bot.projectIds.includes(work.projectId) ||
			bot.readOnlyProjects.includes(work.projectId) ||
			!deps.project(work.projectId) ||
			deps.now() - work.askedAt >= bot.maxMinutes * 60000
		) {
			const sessionId =
				forkReadWorkChat(ctx, work)?.sessionId ?? work.sessionId;
			if (sessionId)
				void forkCloseChat(ctx, sessionId).catch((error) =>
					console.warn("[fork-bots] stop failed", error),
				);
			return finish(bot, work, "closed", "stopped", null);
		}
		if (!placeOf(work))
			return finish(bot, work, "closed", "archived", work.summary);
		const chat = forkReadWorkChat(ctx, work);
		if (chat?.status === "limited") forkResumeAtReset(ctx, chat.sessionId);
		const end = forkBotTurnEnd(ctx, deps, chat, work.askedAt);
		if (!end || goesOn(work, chat, end)) {
			const state =
				chat?.status === "needs_input" || chat?.status === "limited"
					? chat.status
					: "working";
			const terminalId = chat?.terminalId ?? work.terminalId;
			if (state !== work.state || terminalId !== work.terminalId)
				forkSaveBotWork(ctx, work.id, { state, terminalId }, deps.now());
			return;
		}
		if (end.kind === "done")
			return finish(bot, work, "finished", "finished", end.reply);
		if (end.kind === "stopped")
			return finish(bot, work, "closed", "stopped", end.reply);
		finish(
			bot,
			work,
			"failed",
			end.kind === "lost" ? "cut_off" : "failed",
			end.kind === "lost" ? end.reply : end.error,
		);
	};

	return {
		/** Tells the bot about the work that ended since the last look. */
		follow: (bot: ForkBotRow) => {
			for (const work of forkBotWorkRows(ctx, bot.id, { open: true }))
				followOne(bot, work);
		},
		delegate: async (
			botId: string,
			{
				projectId,
				title,
				prompt,
				branch,
				approvedGeneration,
			}: ForkBotWorkRequest,
		): Promise<ForkBotWorkRow> => {
			const bot = forkRequiredBot(ctx, botId);
			if (bot.profile === "developer" && approvedGeneration !== bot.generation)
				refuse("CONFLICT", "Approval required");
			if (
				approvedGeneration !== undefined &&
				approvedGeneration !== bot.generation
			)
				refuse("CONFLICT", "Settings changed");
			forkCheckWorkProject(bot, projectId);
			if (!deps.project(projectId)) refuse("NOT_FOUND", "Project not found");
			if (!forkCanDelegate(bot, projectId))
				refuse("CONFLICT", `${bot.name} is paused. Resume it first.`);
			forkCheckDailyWork(ctx, bot, deps.now());
			checkCapacity(bot);
			const id = randomUUID();
			const createdAt = deps.now();
			ctx.db
				.insert(forkBotWork)
				.values({
					id,
					botId,
					title,
					projectId,
					state: "starting",
					askedAt: createdAt,
					createdAt,
					updatedAt: createdAt,
				})
				.run();
			try {
				const workspace = await deps.workspace({
					id,
					projectId,
					name: title,
					branch:
						branch ?? `bot/${forkAutomationSlug(title)}-${id.slice(0, 6)}`,
					tags: [normalizeWorkspaceTag(bot.name) ?? "bots"],
					runSetup: bot.profile === "full",
				});
				forkSaveBotWork(
					ctx,
					id,
					{ workspaceId: workspace.id, branch: workspace.branch },
					deps.now(),
				);
				forkRequireCurrent(ctx, bot, projectId);
				if (!deps.project(projectId)) refuse("NOT_FOUND", "Project not found");
				const askedAt = deps.now();
				const chat = await deps.launch({
					bot,
					projectId,
					workspaceId: workspace.id,
					agent: bot.worker ?? bot.agent,
					prompt: forkBotWorkPrompt(bot, prompt),
				});
				try {
					forkRequireCurrent(ctx, bot, projectId);
				} catch (error) {
					await forkCloseChat(ctx, chat.sessionId);
					throw error;
				}
				forkSaveBotWork(
					ctx,
					id,
					{ ...chat, state: "working", askedAt },
					deps.now(),
				);
			} catch (error) {
				if (forkBotRow(ctx, botId)?.generation !== bot.generation) throw error;
				forkSaveBotWork(
					ctx,
					id,
					{ state: "failed", summary: messageOf(error) },
					deps.now(),
				);
				throw error;
			}
			return workOf(botId, id);
		},
		followUp: async (
			botId: string,
			workId: string,
			prompt: string,
		): Promise<ForkBotWorkRow> => {
			const bot = forkRequiredBot(ctx, botId);
			const work = workOf(botId, workId);
			forkRequireCurrent(ctx, bot, work.projectId);
			if (
				!deps.project(work.projectId) ||
				!work.sessionId ||
				placeOf(work)?.projectId !== work.projectId
			)
				refuse("CONFLICT", "This project is unavailable");
			const isOpen = forkBotWorkRows(ctx, botId, { open: true }).some(
				(other) => other.id === workId,
			);
			if (!isOpen) checkCapacity(bot);
			const chat = placeOf(work) && forkReadWorkChat(ctx, work);
			const open = chat && (await forkOpenBotChat(ctx, chat));
			if (!open)
				return refuse(
					"CONFLICT",
					"The agent of this work is gone. Give the work away again.",
				);
			forkRequireCurrent(ctx, bot, work.projectId);
			if (
				!deps.project(work.projectId) ||
				placeOf(work)?.projectId !== work.projectId
			)
				refuse("CONFLICT", "Project changed");
			const { sessionId, terminalId } = open;
			const now = deps.now();
			// The message waits for a turn that runs: when the user stops it, the work stops.
			const isWaiting = chat.status !== "idle" && chat.status !== "stopped";
			forkSaveBotWork(
				ctx,
				workId,
				{
					state: "working",
					askedAt: isWaiting ? work.askedAt : now,
					sessionId,
					terminalId,
				},
				now,
			);
			open.send(prompt);
			return workOf(botId, workId);
		},
	};
}
