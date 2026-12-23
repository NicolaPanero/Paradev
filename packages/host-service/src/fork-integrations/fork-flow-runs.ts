import { randomUUID } from "node:crypto";
import {
	FORK_FLOW_STEPS,
	type ForkFlowChanges,
	type ForkFlowChecks,
	type ForkFlowConfig,
	type ForkFlowReason,
	type ForkFlowReport,
	type ForkFlowReportKind,
	type ForkFlowStep,
	type ForkPullRequest,
	type ForkSentryIssue,
	type ForkTaskLink,
} from "@superset/shared/fork-integrations";
import { and, desc, eq, gt, inArray, notInArray } from "drizzle-orm";
import {
	forkAutomationAttempts as attempts,
	type forkAutomationAttempts,
	forkFlowRuns,
} from "../db/fork-schema";
import type { HostServiceContext } from "../types";
import type {
	ForkAutomationEvent,
	ForkAutomationRule,
} from "./fork-automation-sources";

type Ctx = Pick<HostServiceContext, "db">;
export type ForkFlowRun = typeof forkFlowRuns.$inferSelect;
type Attempt = typeof forkAutomationAttempts.$inferSelect;

export interface ForkFlowChat {
	terminalId: string;
	sessionId: string | null;
}

export interface ForkFlowData {
	/** The problem as the source describes it. */
	context: string;
	/** The user started this run, so a paused flow does not hold it. */
	manual?: boolean;
	/** Too many runs started at once: the first step waits for an approval. */
	hold?: boolean;
	/** Steps the user let start. */
	approved: ForkFlowStep[];
	/** Settings of a run that continues an automation without a flow. */
	config?: ForkFlowConfig;
	sentry?: ForkSentryIssue;
	ticket?: ForkTaskLink;
	ticketType?: string;
	draft?: { summary: string; description: string };
	/** What the user wrote when they approved the change. */
	note?: string;
	/** The app asked Jira for the ticket, and may not know the answer. */
	ticketSent?: boolean;
	/** The ticket already moved to its "in progress" status. */
	started?: boolean;
	chats: Partial<Record<ForkFlowReportKind, ForkFlowChat>>;
	reports: Partial<Record<ForkFlowReportKind, ForkFlowReport>>;
	/** The result block that was read last. */
	mark?: string;
	/** The attempt that asked for a missing result block. */
	asked?: string;
	/** Commit and uncommitted files the work started from. */
	base?: string;
	dirty?: string[];
	phase?: "check" | "review";
	repairs?: number;
	checks?: ForkFlowChecks;
	changes?: ForkFlowChanges;
	pullRequest?: ForkPullRequest;
	pullRequestReadAt?: number;
}

export const FORK_FLOW_CLOSED = ["done", "discarded"] as const;
/** More automatic runs than this in an hour wait for the user. */
export const FORK_FLOW_HOURLY_LIMIT = 10;

export function forkFlowConfig(
	rule: Pick<ForkAutomationRule, "options"> | null | undefined,
	run: Pick<ForkFlowRun, "data"> | null,
): ForkFlowConfig | null {
	return rule?.options.flow ?? run?.data.config ?? null;
}

export function forkFlowRun(ctx: Ctx, id: string): ForkFlowRun | null {
	return (
		ctx.db.select().from(forkFlowRuns).where(eq(forkFlowRuns.id, id)).get() ??
		null
	);
}

/**
 * Saves a change of a run that nobody else changed since `run` was read. Returns
 * the new row, or null when the change came too late.
 */
export function forkSaveFlowRun(
	ctx: Ctx,
	run: ForkFlowRun,
	patch: Partial<Omit<ForkFlowRun, "id" | "data" | "updatedAt">> & {
		data?: Partial<ForkFlowData>;
	},
	now: number,
): ForkFlowRun | null {
	const { data, ...fields } = patch;
	return (
		ctx.db
			.update(forkFlowRuns)
			.set({
				...fields,
				...(data ? { data: { ...run.data, ...data } } : {}),
				updatedAt: Math.max(now, run.updatedAt + 1),
			})
			.where(
				and(
					eq(forkFlowRuns.id, run.id),
					eq(forkFlowRuns.updatedAt, run.updatedAt),
				),
			)
			.returning()
			.get() ?? null
	);
}

export function forkStopFlow(
	ctx: Ctx,
	run: ForkFlowRun,
	reason: ForkFlowReason,
	detail: string | null,
	data: Partial<ForkFlowData>,
	now: number,
): ForkFlowRun | null {
	return forkSaveFlowRun(
		ctx,
		run,
		{ state: "stopped", reason, detail, data },
		now,
	);
}

/** The run that owns a ticket, unless it ended. */
export function forkFlowOfTicket(
	ctx: Ctx,
	ticketId: string,
): ForkFlowRun | null {
	return (
		ctx.db
			.select()
			.from(forkFlowRuns)
			.where(
				and(
					eq(forkFlowRuns.ticketId, ticketId),
					notInArray(forkFlowRuns.state, [...FORK_FLOW_CLOSED]),
				),
			)
			.get() ?? null
	);
}

export function forkFlowTargetCount(
	ctx: Ctx,
	ruleId: string,
	target: string,
): number {
	return ctx.db
		.select({ id: forkFlowRuns.id })
		.from(forkFlowRuns)
		.where(
			and(eq(forkFlowRuns.ruleId, ruleId), eq(forkFlowRuns.target, target)),
		)
		.all().length;
}

/** An open run already works on the event's ticket or error. */
export function forkFlowTaken(
	ctx: Ctx,
	rule: ForkAutomationRule,
	event: ForkAutomationEvent,
): boolean {
	if (event.jira && forkFlowOfTicket(ctx, event.jira.id)) return true;
	if (!rule.options.flow || !event.target) return false;
	return !!ctx.db
		.select({ id: forkFlowRuns.id })
		.from(forkFlowRuns)
		.where(
			and(
				eq(forkFlowRuns.ruleId, rule.id),
				eq(forkFlowRuns.target, event.target),
				notInArray(forkFlowRuns.state, [...FORK_FLOW_CLOSED]),
			),
		)
		.get();
}

function tooMany(ctx: Ctx, ruleId: string, now: number): boolean {
	return (
		ctx.db
			.select({ id: forkFlowRuns.id })
			.from(forkFlowRuns)
			.where(
				and(
					eq(forkFlowRuns.ruleId, ruleId),
					gt(forkFlowRuns.createdAt, now - 3_600_000),
				),
			)
			.limit(FORK_FLOW_HOURLY_LIMIT)
			.all().length >= FORK_FLOW_HOURLY_LIMIT
	);
}

export function forkFlowNeedsTicket(
	config: ForkFlowConfig,
	data: Pick<ForkFlowData, "ticket">,
): boolean {
	return config.steps.ticket !== "off" && !!config.ticket && !data.ticket;
}

/** Starts a flow on an event. The first check of the driver moves it on. */
export function forkCreateFlowRun(
	ctx: Ctx,
	rule: ForkAutomationRule,
	event: ForkAutomationEvent,
	options: { now: number; manual?: boolean; config?: ForkFlowConfig },
	values: Partial<Omit<typeof forkFlowRuns.$inferInsert, "data">> & {
		data?: Partial<ForkFlowData>;
	} = {},
): ForkFlowRun {
	const { now, manual } = options;
	const config = rule.options.flow ?? options.config;
	if (!config) throw new Error("This automation has no flow");
	const { data, ...fields } = values;
	const known: ForkFlowData = {
		context: event.context,
		approved: manual ? ["analyze"] : [],
		chats: {},
		reports: {},
		...(manual ? { manual: true } : {}),
		...(!manual && tooMany(ctx, rule.id, now) ? { hold: true } : {}),
		...(rule.options.flow ? {} : { config }),
		...(event.sentry ? { sentry: event.sentry } : {}),
		...(event.jira
			? {
					ticket: {
						connectionId: rule.connectionId,
						taskId: event.jira.id,
						key: event.jira.key,
						title: event.jira.title,
						url: event.jira.url,
					},
					...(event.jira.type ? { ticketType: event.jira.type.name } : {}),
				}
			: {}),
		...data,
	};
	const step = forkFlowNeedsTicket(config, known) ? "ticket" : "analyze";
	const asks = config.steps.analyze === "ask" || known.hold;
	return ctx.db
		.insert(forkFlowRuns)
		.values({
			id: randomUUID(),
			ruleId: rule.id,
			eventKey: event.key,
			target: event.target,
			title: event.title,
			url: event.url,
			state:
				step === "analyze" && asks && !known.approved.includes("analyze")
					? "waiting"
					: "working",
			step,
			ticketId: known.ticket?.taskId ?? null,
			workspaceId: event.workspaceId,
			createdAt: now,
			updatedAt: now,
			...fields,
			data: known,
		})
		.returning()
		.get();
}

/** The attempt a run waits for, after the retries the queue made. */
export function forkFlowAttempt(ctx: Ctx, run: ForkFlowRun): Attempt | null {
	const get = (id: string) =>
		ctx.db.select().from(attempts).where(eq(attempts.id, id)).get();
	let attempt = run.attemptId ? get(run.attemptId) : undefined;
	while (attempt?.state === "retried") {
		const next = ctx.db
			.select()
			.from(attempts)
			.where(eq(attempts.previousAttemptId, attempt.id))
			.get();
		if (!next) break;
		attempt = next;
	}
	return attempt ?? null;
}

/** Ends what the queue still holds for a run. Returns the attempts at work. */
export function forkCloseFlowAttempts(
	ctx: Ctx,
	runId: string,
	now: number,
): Attempt[] {
	const open = ctx.db
		.select()
		.from(attempts)
		.where(
			and(
				eq(attempts.flowRunId, runId),
				inArray(attempts.state, [
					"queued",
					"launching",
					"running",
					"waiting_input",
					"agent_done",
					"failed",
				]),
			),
		)
		.all();
	for (const attempt of open)
		ctx.db
			.update(attempts)
			.set({
				state:
					attempt.state === "agent_done"
						? "verified"
						: attempt.state === "failed"
							? "failed"
							: "cancelled",
				nextAttemptAt: null,
				updatedAt: now,
			})
			.where(eq(attempts.id, attempt.id))
			.run();
	return open.filter((attempt) =>
		["launching", "running", "waiting_input"].includes(attempt.state),
	);
}

/** Runs that are not over, oldest first, then the latest that are. */
export function forkListFlowRuns(
	ctx: Ctx,
	ruleIds: string[],
	closed = 50,
): ForkFlowRun[] {
	if (ruleIds.length === 0) return [];
	const own = inArray(forkFlowRuns.ruleId, ruleIds);
	return [
		...ctx.db
			.select()
			.from(forkFlowRuns)
			.where(and(own, notInArray(forkFlowRuns.state, [...FORK_FLOW_CLOSED])))
			.orderBy(forkFlowRuns.createdAt)
			.all(),
		...(closed
			? ctx.db
					.select()
					.from(forkFlowRuns)
					.where(and(own, inArray(forkFlowRuns.state, [...FORK_FLOW_CLOSED])))
					.orderBy(desc(forkFlowRuns.updatedAt))
					.limit(closed)
					.all()
			: []),
	];
}

export function forkStepsAfter(step: ForkFlowStep): ForkFlowStep[] {
	return FORK_FLOW_STEPS.slice(FORK_FLOW_STEPS.indexOf(step) + 1);
}
