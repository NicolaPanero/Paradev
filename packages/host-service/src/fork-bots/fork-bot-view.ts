import { basename } from "node:path";
import {
	type ForkBot,
	type ForkBotDetail,
	type ForkBotEvent,
	type ForkBotState,
	type ForkBotWork,
	forkScheduleOf,
} from "@superset/shared/fork-integrations";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { forkBotApprovals, forkBotEvents } from "../db/fork-schema";
import { projects } from "../db/schema";
import type { HostServiceContext } from "../types";
import {
	type ForkBotChatCtx,
	type ForkBotChatState,
	forkReadBotChat,
} from "./fork-bot-chat";
import { forkPending } from "./fork-bot-policy";
import {
	type ForkBotCtx,
	type ForkBotRow,
	type ForkBotWorkRow,
	forkBotEventsIn,
	forkBotIsAsked,
	forkBotIsSpent,
	forkBotRequestsToday,
	forkBotRules,
	forkBotWakesToday,
	forkBotWorkRows,
	forkOpenBotQuestions,
} from "./fork-bot-store";

type Ctx = ForkBotCtx & ForkBotChatCtx & Pick<HostServiceContext, "db">;

/** Closed events. Those that still need something show in any case. */
const SHOWN_EVENTS = 50;
const SHOWN_WORK = 20;

function stateOf(
	bot: ForkBotRow,
	chat: ForkBotChatState | null,
	waiting: {
		automatic: number;
		delivered: number;
		atLimit: boolean;
		isSpent: boolean;
	},
): ForkBotState {
	if (chat?.status === "needs_input") return "needs_input";
	if (chat?.status === "limited")
		return waiting.isSpent ? "request_limit" : "limited";
	if (chat?.status === "starting") return "starting";
	if (chat?.status === "working" || waiting.delivered > 0) return "working";
	if (bot.paused) return "paused";
	return waiting.automatic > 0 && waiting.atLimit ? "daily_limit" : "idle";
}

function projectNames(ctx: Ctx): Map<string, string> {
	return new Map(
		ctx.db
			.select()
			.from(projects)
			.all()
			.map((project) => [
				project.id,
				project.name || basename(project.repoPath),
			]),
	);
}

function workView(
	{
		botId: _bot,
		sessionId: _session,
		askedAt: _asked,
		...work
	}: ForkBotWorkRow,
	names: Map<string, string>,
): ForkBotWork {
	return { ...work, projectName: names.get(work.projectId) ?? null };
}

export function forkBotWorkViews(
	ctx: Ctx,
	rows: ForkBotWorkRow[],
): ForkBotWork[] {
	const names = projectNames(ctx);
	return rows.map((row) => workView(row, names));
}

function botView(
	ctx: Ctx,
	bot: ForkBotRow,
	shared: {
		rules: ReturnType<typeof forkBotRules>;
		names: Map<string, string>;
		now: number;
	},
): ForkBot {
	const queued = forkBotEventsIn(ctx, bot.id, "queued");
	const delivered = forkBotEventsIn(ctx, bot.id, "delivered");
	const chat = forkReadBotChat(ctx, bot, forkBotIsAsked(ctx, bot));
	const wakesToday = forkBotWakesToday(bot, shared.now);
	return {
		id: bot.id,
		profile: bot.profile,
		stopped: bot.stopped,
		readOnlyProjects: bot.readOnlyProjects,
		maxMinutes: bot.maxMinutes,
		maxRequests: bot.maxRequests,
		requestsToday: forkBotRequestsToday(bot, shared.now),
		maxDelegations: bot.maxDelegations,
		approvals: forkPending(ctx, bot).map(
			({ id, projectId, title, prompt, createdAt }) => ({
				projectName: shared.names.get(projectId),
				id,
				projectId,
				title,
				prompt,
				createdAt,
			}),
		),
		name: bot.name,
		face: bot.face,
		role: bot.role,
		agent: bot.agent,
		worker: bot.worker,
		projectIds: bot.projectIds,
		language: bot.language,
		maxWakes: bot.maxWakes,
		maxWork: bot.maxWork,
		state: stateOf(bot, chat, {
			automatic: queued.filter((event) => !event.manual).length,
			delivered: delivered.length,
			atLimit: wakesToday >= bot.maxWakes,
			isSpent: forkBotIsSpent(bot, shared.now),
		}),
		paused: bot.paused,
		pausedReason: bot.pausedReason,
		workingOn: delivered.map((event) => event.title).join(" · ") || null,
		limitResetsAt: chat?.limitResetsAt ?? null,
		workspaceId: bot.workspaceId,
		terminalId: chat?.terminalId ?? bot.terminalId,
		lastReply: bot.lastReply,
		lastActiveAt: bot.lastActiveAt,
		context:
			chat?.context ??
			(bot.contextUsed !== null && bot.contextSize
				? { used: bot.contextUsed, size: bot.contextSize }
				: null),
		freshChat: bot.freshChat,
		wakesToday,
		queued: queued.length,
		retryAt:
			queued.length > 0 && bot.retryAt !== null && bot.retryAt > shared.now
				? bot.retryAt
				: null,
		failed: forkBotEventsIn(ctx, bot.id, "failed").length,
		questions: forkOpenBotQuestions(ctx, bot.id).map(
			({ id, question, options, createdAt }) => ({
				id,
				question,
				options,
				createdAt,
			}),
		),
		work: forkBotWorkRows(ctx, bot.id, { open: true }).map((work) =>
			workView(work, shared.names),
		),
		automations: shared.rules
			.filter((rule) => rule.botId === bot.id)
			.map((rule) => ({
				id: rule.id,
				name: rule.name,
				sourceKind: rule.sourceKind,
				enabled: rule.enabled && !rule.pausedReason,
				...(rule.sourceKind === "schedule"
					? { schedule: forkScheduleOf(rule.sourceConfig) }
					: {}),
			})),
		createdAt: bot.createdAt,
	};
}

export function forkBotViews(
	ctx: Ctx,
	bots: ForkBotRow[],
	now = Date.now(),
): ForkBot[] {
	const shared = { rules: forkBotRules(ctx), names: projectNames(ctx), now };
	return bots.map((bot) => botView(ctx, bot, shared));
}

export function forkBotDetail(
	ctx: Ctx,
	bot: ForkBotRow,
	now = Date.now(),
): ForkBotDetail {
	const rules = forkBotRules(ctx);
	const names = projectNames(ctx);
	const closed = ctx.db
		.select()
		.from(forkBotEvents)
		.where(
			and(
				eq(forkBotEvents.botId, bot.id),
				inArray(forkBotEvents.state, ["done", "cancelled"]),
			),
		)
		.orderBy(desc(forkBotEvents.createdAt))
		.limit(SHOWN_EVENTS)
		.all();
	const events = (["failed", "delivered", "queued"] as const)
		.flatMap((state) => forkBotEventsIn(ctx, bot.id, state))
		.concat(closed)
		.sort((a, b) => b.createdAt - a.createdAt)
		.map(
			({
				id,
				source,
				title,
				url,
				state,
				manual,
				error,
				...event
			}): ForkBotEvent => ({
				id,
				source,
				title,
				url,
				state,
				manual,
				ruleName: rules.find((rule) => rule.id === event.ruleId)?.name ?? null,
				error,
				createdAt: event.createdAt,
				updatedAt: event.updatedAt,
			}),
		);
	return {
		...botView(ctx, bot, { rules, names, now }),
		decisions: ctx.db
			.select({
				id: forkBotApprovals.id,
				title: forkBotApprovals.title,
				projectId: forkBotApprovals.projectId,
				state: forkBotApprovals.state,
				updatedAt: forkBotApprovals.updatedAt,
			})
			.from(forkBotApprovals)
			.where(
				and(
					eq(forkBotApprovals.botId, bot.id),
					ne(forkBotApprovals.state, "pending"),
				),
			)
			.orderBy(desc(forkBotApprovals.updatedAt))
			.limit(SHOWN_WORK)
			.all(),
		events,
		pastWork: forkBotWorkRows(ctx, bot.id, { open: false })
			.slice(0, SHOWN_WORK)
			.map((work) => workView(work, names)),
	};
}
