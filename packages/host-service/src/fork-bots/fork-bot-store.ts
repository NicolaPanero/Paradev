import { randomUUID } from "node:crypto";
import {
	FORK_BOT_OPEN_WORK,
	type ForkBotEventSource,
} from "@superset/shared/fork-integrations";
import {
	and,
	asc,
	desc,
	eq,
	inArray,
	isNotNull,
	isNull,
	ne,
	notInArray,
	or,
} from "drizzle-orm";
import {
	forkAutomationRuleOptions,
	forkBotEvents,
	forkBotQuestions,
	forkBots,
	forkBotWork,
	forkJiraAutomations,
} from "../db/fork-schema";
import { projects } from "../db/schema";
import type { HostServiceContext } from "../types";

export type ForkBotCtx = Pick<HostServiceContext, "db" | "organizationId">;
export type ForkBotRow = typeof forkBots.$inferSelect;
export type ForkBotEventRow = typeof forkBotEvents.$inferSelect;
export type ForkBotWorkRow = typeof forkBotWork.$inferSelect;

/** Closed events whose text a bot keeps. */
const KEPT_EVENTS = 200;

export function forkBotRows(ctx: ForkBotCtx): ForkBotRow[] {
	return ctx.db
		.select()
		.from(forkBots)
		.where(eq(forkBots.scope, ctx.organizationId))
		.orderBy(asc(forkBots.createdAt))
		.all();
}

export function forkBotRow(ctx: ForkBotCtx, id: string): ForkBotRow | null {
	return (
		ctx.db
			.select()
			.from(forkBots)
			.where(and(eq(forkBots.id, id), eq(forkBots.scope, ctx.organizationId)))
			.get() ?? null
	);
}

/** The bot whose folder is this workspace. */
export function forkBotOfHome(
	ctx: ForkBotCtx,
	workspaceId: string,
): ForkBotRow | null {
	return (
		forkBotRows(ctx).find((bot) => bot.workspaceId === workspaceId) ?? null
	);
}

export function forkSaveBot(
	ctx: ForkBotCtx,
	id: string,
	patch: Partial<typeof forkBots.$inferInsert>,
): void {
	ctx.db
		.update(forkBots)
		.set({ ...patch, updatedAt: Date.now() })
		.where(eq(forkBots.id, id))
		.run();
}

export function forkBotEventsIn(
	ctx: Pick<ForkBotCtx, "db">,
	botId: string,
	state: ForkBotEventRow["state"],
): ForkBotEventRow[] {
	return ctx.db
		.select()
		.from(forkBotEvents)
		.where(and(eq(forkBotEvents.botId, botId), eq(forkBotEvents.state, state)))
		.orderBy(asc(forkBotEvents.createdAt))
		.all();
}

/**
 * Changes events of one bot. Those that the user cancelled in the meantime, or
 * that another bot has now, stay as they are.
 */
export function forkSaveBotEvents(
	ctx: ForkBotCtx,
	events: Pick<ForkBotEventRow, "id" | "botId">[],
	patch: Partial<typeof forkBotEvents.$inferInsert>,
	now: number,
): void {
	const [first] = events;
	if (!first) return;
	ctx.db
		.update(forkBotEvents)
		.set({ ...patch, updatedAt: now })
		.where(
			and(
				inArray(
					forkBotEvents.id,
					events.map((event) => event.id),
				),
				eq(forkBotEvents.botId, first.botId),
				ne(forkBotEvents.state, "cancelled"),
			),
		)
		.run();
}

/** Old events go away. Those that a limit per target counts only lose their text. */
function forgetOldEvents(ctx: ForkBotCtx, botId: string): void {
	const old = ctx.db
		.select({ id: forkBotEvents.id, counted: forkJiraAutomations.id })
		.from(forkBotEvents)
		.leftJoin(
			forkJiraAutomations,
			and(
				eq(forkJiraAutomations.id, forkBotEvents.ruleId),
				isNotNull(forkBotEvents.target),
			),
		)
		.where(
			and(
				eq(forkBotEvents.botId, botId),
				inArray(forkBotEvents.state, ["done", "cancelled"]),
				ne(forkBotEvents.text, ""),
			),
		)
		.orderBy(desc(forkBotEvents.createdAt))
		.all()
		.slice(KEPT_EVENTS);
	const ids = (counted: boolean) =>
		old.filter((row) => !!row.counted === counted).map((row) => row.id);
	ctx.db
		.update(forkBotEvents)
		.set({ text: "", data: null })
		.where(inArray(forkBotEvents.id, ids(true)))
		.run();
	ctx.db
		.delete(forkBotEvents)
		.where(inArray(forkBotEvents.id, ids(false)))
		.run();
}

export function forkQueueBotEvent(
	ctx: ForkBotCtx,
	botId: string,
	event: {
		source: ForkBotEventSource;
		title: string;
		text: string;
		data?: string | null;
		url?: string | null;
		ruleId?: string;
		target?: string | null;
		manual?: boolean;
	},
	now: number,
): string {
	const id = randomUUID();
	ctx.db
		.insert(forkBotEvents)
		.values({
			id,
			botId,
			...event,
			title: event.title.replace(/\s+/g, " ").trim().slice(0, 300),
			state: "queued",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	forgetOldEvents(ctx, botId);
	return id;
}

/** Events that wait. Those of the user stay in any case. */
const waiting = and(
	eq(forkBotEvents.state, "queued"),
	eq(forkBotEvents.manual, false),
);

/** Whether an event of this automation still waits for its bot. */
export function forkBotEventWaits(ctx: ForkBotCtx, ruleId: string): boolean {
	return !!ctx.db
		.select({ id: forkBotEvents.id })
		.from(forkBotEvents)
		.where(and(eq(forkBotEvents.ruleId, ruleId), waiting))
		.get();
}

/** Cancels what waits of one automation, or of all the automations of a bot. */
export function forkDropBotEvents(
	ctx: ForkBotCtx,
	from: { ruleId: string } | { botId: string },
	now: number,
): void {
	const own =
		"ruleId" in from
			? eq(forkBotEvents.ruleId, from.ruleId)
			: and(
					eq(forkBotEvents.botId, from.botId),
					isNotNull(forkBotEvents.ruleId),
				);
	ctx.db
		.update(forkBotEvents)
		.set({ state: "cancelled", updatedAt: now })
		.where(and(own, waiting))
		.run();
}

/** Gives what waits of an automation to the bot that handles it from now on. */
export function forkMoveBotEvents(
	ctx: ForkBotCtx,
	ruleId: string,
	botId: string,
	now: number,
): void {
	ctx.db
		.update(forkBotEvents)
		.set({ botId, updatedAt: now })
		.where(and(eq(forkBotEvents.ruleId, ruleId), waiting))
		.run();
}

/** The automations that the user or a problem stopped. Their events wait. */
export function forkStoppedRules(ctx: ForkBotCtx): Set<string> {
	const rules = ctx.db
		.select({ id: forkJiraAutomations.id })
		.from(forkJiraAutomations)
		.leftJoin(
			forkAutomationRuleOptions,
			eq(forkAutomationRuleOptions.ruleId, forkJiraAutomations.id),
		)
		.where(
			and(
				eq(forkJiraAutomations.scope, ctx.organizationId),
				or(
					eq(forkJiraAutomations.enabled, false),
					isNotNull(forkAutomationRuleOptions.pausedReason),
				),
			),
		)
		.all();
	return new Set(rules.map((rule) => rule.id));
}

const dayOf = (now: number) => new Date(now).toDateString();

/** Times that events woke the bot since midnight. Messages of the user do not count. */
export function forkBotWakesToday(
	bot: Pick<ForkBotRow, "wakes" | "wakesOn">,
	now: number,
): number {
	return bot.wakesOn === dayOf(now) ? bot.wakes : 0;
}

export function forkBotRequestsToday(
	bot: Pick<ForkBotRow, "requests" | "requestsOn">,
	now: number,
): number {
	return bot.requestsOn === dayOf(now) ? bot.requests : 0;
}

/** Whether a protected bot made all its model requests for today. */
export function forkBotIsSpent(bot: ForkBotRow, now: number): boolean {
	return (
		bot.profile !== "full" && forkBotRequestsToday(bot, now) >= bot.maxRequests
	);
}

export function forkCountBotWake(
	ctx: ForkBotCtx,
	botId: string,
	now: number,
): void {
	const bot = forkBotRow(ctx, botId);
	if (bot)
		forkSaveBot(ctx, botId, {
			wakes: forkBotWakesToday(bot, now) + 1,
			wakesOn: dayOf(now),
		});
}

/** Whether events can wake the bot now. The user always can. */
export function forkBotCanWake(bot: ForkBotRow, now: number): boolean {
	return !bot.paused && forkBotWakesToday(bot, now) < bot.maxWakes;
}

/** Whether the bot is writing the note for its next chat. */
export function forkWritesNote(
	bot: Pick<ForkBotRow, "handover" | "handoverAt">,
): boolean {
	return bot.handoverAt !== null && bot.handover === null;
}

/** Whether Paradev waits for an answer of the bot. */
export function forkBotIsAsked(
	ctx: Pick<ForkBotCtx, "db">,
	bot: ForkBotRow,
): boolean {
	return (
		forkWritesNote(bot) || forkBotEventsIn(ctx, bot.id, "delivered").length > 0
	);
}

/**
 * Leaves out the cut-off chats that a bot starts again by itself. A chat with
 * messages of the user stays: only the user knows if they still count.
 */
export function forkWithoutBotTurns<
	T extends {
		sessionId: string;
		scopeId: string;
		prompts: unknown[];
		pausedPrompts: unknown[];
	},
>(db: ForkBotCtx["db"], chats: T[]): T[] {
	const bots = chats.length > 0 ? db.select().from(forkBots).all() : [];
	return chats.filter((chat) => {
		if (chat.prompts.length > 0 || chat.pausedPrompts.length > 0) return true;
		const bot = bots.find(
			(row) =>
				row.workspaceId === chat.scopeId && row.sessionId === chat.sessionId,
		);
		return !bot || !forkBotIsAsked({ db }, bot);
	});
}

/** How often an automation already woke its bot for one issue or pull request. */
export function forkBotTargetCount(
	ctx: ForkBotCtx,
	ruleId: string,
	target: string,
): number {
	return ctx.db
		.select({ id: forkBotEvents.id })
		.from(forkBotEvents)
		.where(
			and(
				eq(forkBotEvents.ruleId, ruleId),
				eq(forkBotEvents.target, target),
				notInArray(forkBotEvents.state, ["cancelled", "failed"]),
			),
		)
		.all().length;
}

export function forkOpenBotQuestions(ctx: ForkBotCtx, botId: string) {
	return ctx.db
		.select()
		.from(forkBotQuestions)
		.where(
			and(
				eq(forkBotQuestions.botId, botId),
				eq(forkBotQuestions.state, "open"),
			),
		)
		.orderBy(asc(forkBotQuestions.createdAt))
		.all();
}

export function forkBotWorkRows(
	ctx: ForkBotCtx,
	botId: string,
	{ open }: { open?: boolean } = {},
): ForkBotWorkRow[] {
	return ctx.db
		.select()
		.from(forkBotWork)
		.where(
			and(
				eq(forkBotWork.botId, botId),
				open === undefined
					? undefined
					: (open ? inArray : notInArray)(forkBotWork.state, [
							...FORK_BOT_OPEN_WORK,
						]),
			),
		)
		.orderBy(desc(forkBotWork.createdAt))
		.all();
}

export function forkSaveBotWork(
	ctx: ForkBotCtx,
	id: string,
	patch: Partial<typeof forkBotWork.$inferInsert>,
	now: number,
): void {
	ctx.db
		.update(forkBotWork)
		.set({ ...patch, updatedAt: now })
		.where(eq(forkBotWork.id, id))
		.run();
}

/**
 * An automation of a bot has a project only because each one needs it. When
 * that project goes away for good, the automation goes on with another.
 */
export function forkKeepBotAutomations(
	db: ForkBotCtx["db"],
	projectId: string,
): void {
	const other = db
		.select({ id: projects.id })
		.from(projects)
		.where(and(ne(projects.id, projectId), isNull(projects.deletedAt)))
		.get();
	if (!other) return;
	const kept = db
		.select({ id: forkJiraAutomations.id })
		.from(forkJiraAutomations)
		.innerJoin(
			forkAutomationRuleOptions,
			eq(forkAutomationRuleOptions.ruleId, forkJiraAutomations.id),
		)
		.where(
			and(
				eq(forkJiraAutomations.projectId, projectId),
				isNotNull(forkAutomationRuleOptions.botId),
				notInArray(forkAutomationRuleOptions.sourceKind, [
					"pr_comments",
					"ci_failure",
				]),
			),
		)
		.all();
	db.update(forkJiraAutomations)
		.set({ projectId: other.id })
		.where(
			inArray(
				forkJiraAutomations.id,
				kept.map((rule) => rule.id),
			),
		)
		.run();
}

/** The automations that wake each bot. */
export function forkBotRules(ctx: ForkBotCtx) {
	return ctx.db
		.select({
			id: forkJiraAutomations.id,
			name: forkJiraAutomations.name,
			enabled: forkJiraAutomations.enabled,
			pausedReason: forkAutomationRuleOptions.pausedReason,
			sourceKind: forkAutomationRuleOptions.sourceKind,
			sourceConfig: forkAutomationRuleOptions.sourceConfig,
			botId: forkAutomationRuleOptions.botId,
		})
		.from(forkJiraAutomations)
		.innerJoin(
			forkAutomationRuleOptions,
			eq(forkAutomationRuleOptions.ruleId, forkJiraAutomations.id),
		)
		.where(eq(forkJiraAutomations.scope, ctx.organizationId))
		.all()
		.filter((rule) => rule.botId !== null);
}
