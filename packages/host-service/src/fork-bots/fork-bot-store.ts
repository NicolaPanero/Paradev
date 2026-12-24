import { randomUUID } from "node:crypto";
import {
	FORK_BOT_OPEN_WORK,
	type ForkBotEventSource,
} from "@superset/shared/fork-integrations";
import { and, asc, desc, eq, gte, inArray, notInArray } from "drizzle-orm";
import {
	forkAutomationRuleOptions,
	forkBotEvents,
	forkBotQuestions,
	forkBots,
	forkBotWork,
	forkJiraAutomations,
} from "../db/fork-schema";
import type { HostServiceContext } from "../types";

export type ForkBotCtx = Pick<HostServiceContext, "db" | "organizationId">;
export type ForkBotRow = typeof forkBots.$inferSelect;
export type ForkBotEventRow = typeof forkBotEvents.$inferSelect;
export type ForkBotWorkRow = typeof forkBotWork.$inferSelect;

/** Closed events kept for the history of a bot. */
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
	ctx: ForkBotCtx,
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

export function forkSaveBotEvents(
	ctx: ForkBotCtx,
	events: Pick<ForkBotEventRow, "id">[],
	patch: Partial<typeof forkBotEvents.$inferInsert>,
	now: number,
): void {
	if (events.length === 0) return;
	ctx.db
		.update(forkBotEvents)
		.set({ ...patch, updatedAt: now })
		.where(
			inArray(
				forkBotEvents.id,
				events.map((event) => event.id),
			),
		)
		.run();
}

export function forkQueueBotEvent(
	ctx: ForkBotCtx,
	botId: string,
	event: {
		source: ForkBotEventSource;
		title: string;
		text: string;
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
			title: event.title.slice(0, 300),
			state: "queued",
			createdAt: now,
			updatedAt: now,
		})
		.run();
	const old = ctx.db
		.select({ id: forkBotEvents.id })
		.from(forkBotEvents)
		.where(
			and(
				eq(forkBotEvents.botId, botId),
				inArray(forkBotEvents.state, ["done", "cancelled"]),
			),
		)
		.orderBy(desc(forkBotEvents.createdAt))
		.all()
		.slice(KEPT_EVENTS)
		.map((row) => row.id);
	if (old.length > 0)
		ctx.db.delete(forkBotEvents).where(inArray(forkBotEvents.id, old)).run();
	return id;
}

/** Cancels events that wait, of one automation or of one bot. Those of the user stay. */
export function forkDropBotEvents(
	ctx: ForkBotCtx,
	from: { ruleId: string } | { botId: string },
	now: number,
): void {
	ctx.db
		.update(forkBotEvents)
		.set({ state: "cancelled", updatedAt: now })
		.where(
			and(
				"ruleId" in from
					? eq(forkBotEvents.ruleId, from.ruleId)
					: eq(forkBotEvents.botId, from.botId),
				eq(forkBotEvents.state, "queued"),
				eq(forkBotEvents.manual, false),
			),
		)
		.run();
}

/** Times that events woke the bot since midnight. Messages of the user do not count. */
export function forkBotWakesToday(
	ctx: ForkBotCtx,
	botId: string,
	now: number,
): number {
	const midnight = new Date(now);
	midnight.setHours(0, 0, 0, 0);
	const wakes = ctx.db
		.selectDistinct({ deliveredAt: forkBotEvents.deliveredAt })
		.from(forkBotEvents)
		.where(
			and(
				eq(forkBotEvents.botId, botId),
				eq(forkBotEvents.manual, false),
				gte(forkBotEvents.deliveredAt, midnight.getTime()),
			),
		)
		.all();
	return wakes.length;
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

/** The automations that wake each bot. */
export function forkBotRules(ctx: ForkBotCtx) {
	return ctx.db
		.select({
			id: forkJiraAutomations.id,
			name: forkJiraAutomations.name,
			enabled: forkJiraAutomations.enabled,
			pausedReason: forkAutomationRuleOptions.pausedReason,
			sourceKind: forkAutomationRuleOptions.sourceKind,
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
