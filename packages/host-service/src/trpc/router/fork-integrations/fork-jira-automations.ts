import { randomUUID } from "node:crypto";
import {
	FORK_SCHEDULE_LIMITS,
	type ForkScheduleConfig,
	type ForkScheduleGap,
	forkSameSchedule,
	forkScheduleConfig,
	forkScheduleGap,
	forkScheduleOf,
} from "@superset/shared/fork-integrations";
import { workspaceTagsInputSchema } from "@superset/shared/workspace-tags";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import {
	FORK_AUTOMATION_ATTEMPT_STATES,
	forkAutomationAttempts,
	forkAutomationSettings,
	forkJiraAutomationLaunches,
	forkJiraAutomationRuns,
	forkJiraAutomations,
} from "../../../db/fork-schema";
import { projects } from "../../../db/schema";
import { forkBotsOfHost } from "../../../fork-bots/fork-bot-host";
import {
	forkBotRow,
	forkDropBotEvents,
	forkMoveBotEvents,
} from "../../../fork-bots/fork-bot-store";
import {
	FORK_AUTOMATION_ACTIVE_STATES,
	forkAutomationLimits,
	forkAutomationPrompt,
	forkAutomationRule,
	forkDropAutomationQueue,
	forkPreviewAutomationEvents,
	forkQueueAutomationEvent,
	forkQueueBotAutomationEvent,
	forkQueueReasons,
	forkRetryAutomationAttempt,
	forkSaveAutomationOptions,
} from "../../../fork-integrations/fork-automation-engine";
import {
	type ForkAutomationEvent,
	type ForkAutomationRule,
	forkAutomationSources,
	forkAutomationWorkspaceTags,
	forkJiraEvents,
	forkJiraStart,
} from "../../../fork-integrations/fork-automation-sources";
import {
	forkCheckAgent,
	forkCheckFlowAgents,
} from "../../../fork-integrations/fork-check-agents";
import {
	forkCreateFlowRun,
	forkFlowTaken,
} from "../../../fork-integrations/fork-flow-runs";
import {
	forkFlowsOfHost,
	forkKickAutomations,
} from "../../../fork-integrations/fork-jira-automations";
import { forkJiraLaunchSchema } from "../../../fork-integrations/fork-jira-launch";
import { forkAutomationStatus } from "../../../fork-integrations/fork-jira-status-mapping";
import {
	forkSentryEvents,
	forkSentrySearchSchema,
} from "../../../fork-integrations/fork-sentry-source";
import { forkServices } from "../../../fork-integrations/fork-services";
import type { HostServiceContext } from "../../../types";
import { forkBotProcedures } from "./fork-bot-procedures";
import {
	forkFlowConfigSchema,
	forkFlowCounts,
	forkFlowProcedures,
	forkLocalAutomationProcedure as local,
} from "./fork-flow-procedures";

const id = z.object({ id: z.string().uuid() });
const sourceKind = z.enum([
	"jira",
	"sentry",
	"manual",
	"pr_comments",
	"ci_failure",
	"schedule",
]);
const timeZone = z
	.string()
	.min(1)
	.max(100)
	.refine((value) => {
		try {
			new Intl.DateTimeFormat("en-US", { timeZone: value });
			return true;
		} catch {
			return false;
		}
	}, "Unknown time zone");
const weekdays = z.array(z.number().int().min(0).max(6)).min(1).max(7);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const scheduleConfig = z.object({
	days: weekdays,
	time: clock,
	timeZone,
	/** Left out by clients that know a single time. */
	entries: z
		.array(
			z.object({
				days: weekdays,
				times: z.array(clock).max(FORK_SCHEDULE_LIMITS.times),
				repeat: z
					.object({
						every: z.number(),
						unit: z.enum(["minutes", "hours"]),
						from: clock,
						to: clock,
					})
					.nullable(),
			}),
		)
		.min(1)
		.max(FORK_SCHEDULE_LIMITS.entries)
		.optional(),
}) satisfies z.ZodType<ForkScheduleConfig>;
const SCHEDULE_GAPS: Record<ForkScheduleGap, string> = {
	days: "Choose the days of each part of the schedule",
	times: "Choose the times of each part of the schedule",
	interval: `Choose a whole interval from ${FORK_SCHEDULE_LIMITS.minMinutes} minutes to less than a day`,
	window: "The end of a repeated run must come after its start",
};
const ruleOptions = z.object({
	sourceKind: sourceKind.default("jira"),
	schedule: scheduleConfig.optional(),
	sentry: forkSentrySearchSchema.optional(),
	/** Left out by clients that do not know flows, null for a single run. */
	flow: forkFlowConfigSchema.nullish(),
	/** The bot to wake instead. Left out by clients that do not know bots. */
	botId: z.string().uuid().nullish(),
	workspaceTags: workspaceTagsInputSchema.nullish(),
	jiraStart: z
		.union([
			z.literal("inherit"),
			z.literal("keep"),
			z.object({
				projectKey: z.string().trim().min(1).max(100),
				statusId: z.string().trim().min(1).max(100),
				statusName: z.string().trim().min(1).max(250),
			}),
		])
		.optional(),
	refire: z.enum(["never", "status_change"]).default("never"),
	catchupMinutes: z
		.number()
		.int()
		.min(0)
		.max(7 * 24 * 60)
		.default(120),
	verifyCommand: z.string().trim().max(2000).nullable().default(null),
	retryLimit: z.number().int().min(1).max(5).default(3),
	targetLimit: z.number().int().min(1).max(50).nullable().default(null),
});
type RuleOptions = z.infer<typeof ruleOptions>;

/** A schedule that is new or different starts from now. */
function scheduleRow(
	config: ForkScheduleConfig | undefined,
	previous?: ForkAutomationRule,
) {
	const next = forkScheduleOf({ ...config });
	const { sourceKind, sourceConfig } = previous?.options ?? {};
	const isSame =
		sourceKind === "schedule" &&
		!!sourceConfig &&
		forkSameSchedule(forkScheduleOf(sourceConfig), next);
	const since = isSame ? sourceConfig.since : Date.now();
	return {
		...forkScheduleConfig(next),
		...(since === undefined ? {} : { since }),
	};
}

function optionsRow(options: RuleOptions, previous?: ForkAutomationRule) {
	const workspaceTags =
		options.workspaceTags === undefined && previous
			? forkAutomationWorkspaceTags(previous)
			: options.workspaceTags;
	const flow =
		options.flow === undefined
			? (previous?.options.flow ?? null)
			: options.flow;
	const sentry =
		options.sentry ?? forkSentrySearch(previous?.options.sourceConfig);
	return {
		flow,
		botId:
			options.botId !== undefined || flow
				? (options.botId ?? null)
				: (previous?.options.botId ?? null),
		sourceKind: options.sourceKind,
		sourceConfig: {
			...(options.sourceKind === "schedule"
				? scheduleRow(options.schedule, previous)
				: {}),
			...(options.sourceKind === "sentry" ? { sentry } : {}),
			...(options.sourceKind === "jira" || flow?.ticket
				? {
						jiraStart:
							options.jiraStart ??
							(previous ? forkJiraStart(previous) : "inherit"),
					}
				: {}),
			...(workspaceTags != null ? { workspaceTags } : {}),
		},
		refire: options.refire,
		catchupMinutes: options.catchupMinutes,
		verifyCommand: options.verifyCommand || null,
		retryLimit: options.retryLimit,
		targetLimit: options.targetLimit,
	};
}

/** Names every choice, so that an edit also clears one. */
const launchRow = (launch: z.infer<typeof forkJiraLaunchSchema>) => ({
	surface: launch.surface,
	model: launch.model ?? null,
	effort: launch.effort ?? null,
	ultracode: launch.ultracode ?? null,
	accountSelection: launch.accountSelection ?? null,
});

function forkSentrySearch(config: Record<string, unknown> | undefined) {
	const parsed = forkSentrySearchSchema.safeParse(config?.sentry);
	return parsed.success ? parsed.data : undefined;
}

function sameSentrySearch(
	a: Record<string, unknown>,
	b: Record<string, unknown>,
): boolean {
	const key = (config: Record<string, unknown>) => {
		const search = forkSentrySearch(config);
		return (
			search &&
			JSON.stringify([
				[...search.projects].sort(),
				[...search.environments].sort(),
				search.query,
			])
		);
	};
	return key(a) === key(b);
}

const FLOW_KINDS = ["jira", "sentry", "manual"];

function checkBot(ctx: HostServiceContext, botId: string | null | undefined) {
	if (botId && !forkBotRow(ctx, botId))
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "The bot of this automation is gone. Choose another one.",
		});
}

function checkOptions(
	ctx: HostServiceContext,
	input: { jql: string; options?: RuleOptions },
	previous?: ForkAutomationRule,
) {
	const kind = input.options?.sourceKind ?? "jira";
	checkBot(ctx, input.options?.botId);
	if (input.options?.botId && input.options.flow)
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "Choose a flow or a bot, not both",
		});
	if (kind === "jira" && !input.jql.trim())
		throw new TRPCError({ code: "BAD_REQUEST", message: "Write a JQL query" });
	if (
		kind === "sentry" &&
		!input.options?.sentry &&
		!forkSentrySearch(previous?.options.sourceConfig)
	)
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "Choose which Sentry errors start this automation",
		});
	if (input.options?.flow && !FLOW_KINDS.includes(kind))
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "This event starts a single run, not a flow",
		});
	if (kind !== "schedule") return;
	const schedule = input.options?.schedule;
	if (!schedule)
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "Choose the days and the time",
		});
	const gap = schedule.entries && forkScheduleGap(schedule.entries);
	if (gap)
		throw new TRPCError({ code: "BAD_REQUEST", message: SCHEDULE_GAPS[gap] });
}

/** Asks the service for the rule's events once, so a wrong filter fails now. */
async function checkSource(
	ctx: HostServiceContext,
	kind: RuleOptions["sourceKind"],
	connectionId: string,
	jql: string,
	sentry: RuleOptions["sentry"],
) {
	const services = forkServices(ctx);
	if (kind === "jira") {
		services.jira.assert(connectionId);
		await services.jira.list(connectionId, jql);
	}
	if (kind === "sentry") {
		services.sentry.assert(connectionId);
		if (sentry) await services.sentry.search(connectionId, sentry, 1);
	}
}

function ownedRule(ctx: HostServiceContext, ruleId: string) {
	const rule = forkAutomationRule(ctx, ruleId);
	if (!rule)
		throw new TRPCError({ code: "NOT_FOUND", message: "Automation not found" });
	return rule;
}

function ownedAttempt(ctx: HostServiceContext, attemptId: string) {
	const attempt = ctx.db
		.select()
		.from(forkAutomationAttempts)
		.where(eq(forkAutomationAttempts.id, attemptId))
		.get();
	if (!attempt || !forkAutomationRule(ctx, attempt.ruleId))
		throw new TRPCError({ code: "NOT_FOUND", message: "Run not found" });
	return attempt;
}

interface ManualInput {
	taskKey?: string;
	reference?: string;
	title?: string;
	details?: string;
}

async function manualEvent(
	ctx: HostServiceContext,
	rule: ForkAutomationRule,
	{ taskKey, reference, title, details }: ManualInput,
): Promise<ForkAutomationEvent> {
	const key = `manual:${randomUUID()}`;
	if (rule.options.sourceKind === "manual") {
		if (!title)
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: "Write what this run is about",
			});
		return {
			key,
			target: null,
			title,
			url: null,
			workspaceId: null,
			occurredAt: null,
			context: [title, details].filter(Boolean).join("\n\n"),
			items: [{ key, text: "" }],
		};
	}
	if (rule.options.sourceKind === "sentry") {
		if (!reference)
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: "Choose the Sentry error to run on",
			});
		const [event] = forkSentryEvents([
			await forkServices(ctx).sentry.issue(rule.connectionId, reference),
		]);
		if (!event)
			throw new TRPCError({ code: "NOT_FOUND", message: "Error not found" });
		return { ...event, key, items: [{ key, text: "" }] };
	}
	if (rule.options.sourceKind === "jira") {
		if (!taskKey)
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: "Choose the issue to run on",
			});
		const task = await forkServices(ctx).jira.get(rule.connectionId, taskKey);
		const [event] = forkJiraEvents(rule, [task]);
		if (!event)
			throw new TRPCError({ code: "NOT_FOUND", message: "Issue not found" });
		return { ...event, key, items: [{ key, text: "" }] };
	}
	if (rule.options.sourceKind === "schedule")
		return {
			key,
			target: null,
			title: `${rule.name} · ${new Date().toISOString().slice(0, 10)}`,
			url: null,
			workspaceId: null,
			occurredAt: null,
			context: "Run started by hand.",
			items: [{ key, text: "" }],
		};
	const event = (
		await forkAutomationSources(ctx)[rule.options.sourceKind](rule)
	).find((candidate) => candidate.items.length > 0);
	if (!event)
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "There is nothing for this automation to act on now",
		});
	return { ...event, key };
}

export const forkJiraAutomationProcedures = {
	...forkFlowProcedures,
	...forkBotProcedures,
	automationList: local
		.input(z.object({ connectionId: z.string().optional() }))
		.query(({ ctx, input }) => {
			const rules = ctx.db
				.select()
				.from(forkJiraAutomations)
				.where(
					and(
						eq(forkJiraAutomations.scope, ctx.organizationId),
						input.connectionId === undefined
							? undefined
							: eq(forkJiraAutomations.connectionId, input.connectionId),
					),
				)
				.all();
			const flows = forkFlowCounts(
				ctx,
				rules.map((rule) => rule.id),
			);
			const counts = ctx.db
				.select({
					ruleId: forkAutomationAttempts.ruleId,
					state: forkAutomationAttempts.state,
				})
				.from(forkAutomationAttempts)
				.where(
					and(
						inArray(
							forkAutomationAttempts.ruleId,
							rules.map((rule) => rule.id),
						),
						isNull(forkAutomationAttempts.flowRunId),
					),
				)
				.all();
			return rules.map((rule) => {
				const resolved = forkAutomationRule(ctx, rule.id);
				const own = counts.filter((row) => row.ruleId === rule.id);
				const count = (...states: string[]) =>
					own.filter((row) => states.includes(row.state)).length;
				return {
					...rule,
					options: resolved?.options ?? null,
					workspaceTags: resolved
						? forkAutomationWorkspaceTags(resolved)
						: null,
					jiraStart: resolved ? forkJiraStart(resolved) : ("inherit" as const),
					queued: count("queued"),
					running: count(...FORK_AUTOMATION_ACTIVE_STATES),
					launch:
						ctx.db
							.select()
							.from(forkJiraAutomationLaunches)
							.where(eq(forkJiraAutomationLaunches.ruleId, rule.id))
							.get() ?? null,
					attention: count("failed", "unknown", "waiting_input"),
					active: count("queued", "launching", "running", "verifying"),
					flows: flows.get(rule.id) ?? null,
				};
			});
		}),
	automationCreate: local
		.input(
			z.object({
				connectionId: z.string().default(""),
				projectId: z.string().uuid(),
				name: z.string().trim().min(1).max(200),
				jql: z.string().trim().max(4000),
				agent: z.string().min(1).max(200),
				prompt: z.string().trim().min(1).max(20000),
				launch: forkJiraLaunchSchema.optional(),
				options: ruleOptions.optional(),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			checkOptions(ctx, input);
			const kind = input.options?.sourceKind ?? "jira";
			if (
				!ctx.db
					.select({ id: projects.id })
					.from(projects)
					.where(eq(projects.id, input.projectId))
					.get()
			)
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Project not found",
				});
			const rules = ctx.db
				.select({ id: forkJiraAutomations.id })
				.from(forkJiraAutomations)
				.where(eq(forkJiraAutomations.scope, ctx.organizationId))
				.all();
			if (rules.length >= 100)
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "At most 100 automations per host",
				});
			await checkSource(
				ctx,
				kind,
				input.connectionId,
				input.jql,
				input.options?.sentry,
			);
			if (input.launch) await forkCheckAgent(ctx, input.agent, input.launch);
			await forkCheckFlowAgents(ctx, input.options?.flow);
			const { launch, options, ...fields } = input;
			const rule = {
				...fields,
				id: randomUUID(),
				scope: ctx.organizationId,
				enabled: kind === "manual",
				initialized: false,
			};
			ctx.db.transaction((tx) => {
				tx.insert(forkJiraAutomations).values(rule).run();
				if (launch)
					tx.insert(forkJiraAutomationLaunches)
						.values({ ruleId: rule.id, ...launch })
						.run();
			});
			if (options) forkSaveAutomationOptions(ctx, rule.id, optionsRow(options));
			return { id: rule.id };
		}),
	automationUpdate: local
		.input(
			id.extend({
				connectionId: z.string().optional(),
				name: z.string().trim().min(1).max(200),
				jql: z.string().trim().max(4000),
				agent: z.string().min(1).max(200),
				prompt: z.string().trim().min(1).max(20000),
				projectId: z.string().uuid(),
				launch: forkJiraLaunchSchema.optional(),
				options: ruleOptions,
			}),
		)
		.mutation(async ({ ctx, input }) => {
			const rule = ownedRule(ctx, input.id);
			checkOptions(ctx, input, rule);
			const connectionId = input.connectionId ?? rule.connectionId;
			const row = optionsRow(input.options, rule);
			const { botId } = rule.options;
			const isNewHandler = !!botId && row.botId !== botId;
			const wasStranded = isNewHandler && !forkBotRow(ctx, botId);
			const sourceChanged =
				connectionId !== rule.connectionId ||
				input.jql !== rule.jql ||
				input.options.sourceKind !== rule.options.sourceKind ||
				input.options.refire !== rule.options.refire ||
				!sameSentrySearch(row.sourceConfig, rule.options.sourceConfig);
			if (sourceChanged)
				await checkSource(
					ctx,
					input.options.sourceKind,
					connectionId,
					input.jql,
					forkSentrySearch(row.sourceConfig),
				);
			if (input.launch) await forkCheckAgent(ctx, input.agent, input.launch);
			await forkCheckFlowAgents(ctx, input.options.flow);
			ctx.db.transaction((tx) => {
				tx.update(forkJiraAutomations)
					.set({
						connectionId,
						name: input.name,
						jql: input.jql,
						agent: input.agent,
						prompt: input.prompt,
						projectId: input.projectId,
						...(sourceChanged ? { initialized: false } : {}),
					})
					.where(eq(forkJiraAutomations.id, rule.id))
					.run();
				if (input.launch)
					tx.insert(forkJiraAutomationLaunches)
						.values({ ruleId: rule.id, ...input.launch })
						.onConflictDoUpdate({
							target: forkJiraAutomationLaunches.ruleId,
							set: launchRow(input.launch),
						})
						.run();
			});
			forkSaveAutomationOptions(ctx, rule.id, {
				...row,
				...(wasStranded ? { pausedReason: null, failures: 0 } : {}),
			});
			if (isNewHandler && row.botId)
				forkMoveBotEvents(ctx, rule.id, row.botId, Date.now());
			if (row.botId) forkBotsOfHost()?.advance(row.botId);
			forkFlowsOfHost()?.advance();
			if (wasStranded) forkKickAutomations();
			return { ok: true, baseline: sourceChanged };
		}),
	/**
	 * `backlog` says what to do with matches found while the rule was paused.
	 * By default a pause made by the user skips them and an automatic one runs them.
	 */
	automationEnable: local
		.input(
			id.extend({
				enabled: z.boolean(),
				backlog: z.enum(["skip", "run"]).optional(),
			}),
		)
		.mutation(({ ctx, input }) => {
			const rule = ownedRule(ctx, input.id);
			if (input.enabled) checkBot(ctx, rule.options.botId);
			const skip =
				input.enabled &&
				(input.backlog
					? input.backlog === "skip"
					: !rule.enabled && !rule.options.pausedReason);
			if (skip && input.backlog) forkDropAutomationQueue(ctx, rule.id);
			if (skip && rule.options.sourceKind === "schedule")
				forkSaveAutomationOptions(ctx, rule.id, {
					sourceConfig: { ...rule.options.sourceConfig, since: Date.now() },
				});
			ctx.db
				.update(forkJiraAutomations)
				.set({
					enabled: input.enabled,
					...(skip ? { initialized: false } : {}),
				})
				.where(
					and(
						eq(forkJiraAutomations.scope, ctx.organizationId),
						eq(forkJiraAutomations.id, input.id),
					),
				)
				.run();
			if (input.enabled) {
				forkSaveAutomationOptions(ctx, input.id, {
					pausedReason: null,
					failures: 0,
				});
				forkKickAutomations();
				if (rule.options.botId) forkBotsOfHost()?.advance(rule.options.botId);
			}
			return { ok: true };
		}),
	automationDelete: local.input(id).mutation(({ ctx, input }) => {
		if (forkAutomationRule(ctx, input.id))
			forkDropBotEvents(ctx, { ruleId: input.id }, Date.now());
		ctx.db
			.delete(forkJiraAutomations)
			.where(
				and(
					eq(forkJiraAutomations.scope, ctx.organizationId),
					eq(forkJiraAutomations.id, input.id),
				),
			)
			.run();
		return { ok: true };
	}),
	/** Kept for released desktop builds; newer ones read automationAttempts. */
	automationRuns: local.input(id).query(({ ctx, input }) =>
		ctx.db
			.select({
				taskKey: forkJiraAutomationRuns.taskKey,
				workspaceId: forkJiraAutomationRuns.workspaceId,
				error: forkJiraAutomationRuns.error,
				createdAt: forkJiraAutomationRuns.createdAt,
			})
			.from(forkJiraAutomationRuns)
			.innerJoin(
				forkJiraAutomations,
				eq(forkJiraAutomations.id, forkJiraAutomationRuns.ruleId),
			)
			.where(
				and(
					eq(forkJiraAutomations.scope, ctx.organizationId),
					eq(forkJiraAutomations.id, input.id),
				),
			)
			.orderBy(desc(forkJiraAutomationRuns.createdAt))
			.limit(20)
			.all(),
	),
	automationAttempts: local
		.input(
			z.object({
				id: z.string().uuid().optional(),
				connectionId: z.string().optional(),
				state: z
					.string()
					.pipe(z.enum(FORK_AUTOMATION_ATTEMPT_STATES))
					.optional(),
			}),
		)
		.query(({ ctx, input }) => {
			const rules = new Map(
				ctx.db
					.select({
						id: forkJiraAutomations.id,
						name: forkJiraAutomations.name,
						connectionId: forkJiraAutomations.connectionId,
					})
					.from(forkJiraAutomations)
					.where(eq(forkJiraAutomations.scope, ctx.organizationId))
					.all()
					.filter(
						(rule) =>
							!input.connectionId || rule.connectionId === input.connectionId,
					)
					.map((rule) => [rule.id, rule.name]),
			);
			if (rules.size === 0 || (input.id && !rules.has(input.id))) return [];
			const reasons = forkQueueReasons(ctx);
			return ctx.db
				.select()
				.from(forkAutomationAttempts)
				.where(
					and(
						isNull(forkAutomationAttempts.flowRunId),
						input.state
							? eq(forkAutomationAttempts.state, input.state)
							: undefined,
						input.id
							? eq(forkAutomationAttempts.ruleId, input.id)
							: inArray(forkAutomationAttempts.ruleId, [...rules.keys()]),
					),
				)
				.orderBy(
					input.state === "queued"
						? asc(forkAutomationAttempts.createdAt)
						: desc(forkAutomationAttempts.createdAt),
				)
				.limit(input.id ? 30 : 100)
				.all()
				.filter((attempt) => rules.has(attempt.ruleId))
				.map(({ prompt: _prompt, ...attempt }) => ({
					...attempt,
					...reasons.get(attempt.id),
					ruleName: rules.get(attempt.ruleId) ?? "",
				}));
		}),
	automationAttemptAction: local
		.input(
			z.object({
				attemptId: z.string().uuid(),
				action: z.enum(["retry", "cancel", "verified", "release"]),
			}),
		)
		.mutation(({ ctx, input }) => {
			const attempt = ownedAttempt(ctx, input.attemptId);
			if (attempt.flowRunId)
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "This run belongs to a flow. Decide on the flow instead.",
				});
			const now = Date.now();
			const refuse = (message: string): never => {
				throw new TRPCError({ code: "BAD_REQUEST", message });
			};
			if (input.action === "retry") {
				if (
					!["failed", "unknown", "cancelled", "skipped", "agent_done"].includes(
						attempt.state,
					)
				)
					refuse("This run cannot be run again now");
				const created = forkRetryAutomationAttempt(
					ctx,
					{ ...attempt, manual: true },
					now,
				);
				forkKickAutomations();
				return { id: created };
			}
			if (input.action === "cancel" && attempt.state !== "queued")
				refuse("Only runs waiting in the queue can be cancelled");
			if (
				input.action === "verified" &&
				!["agent_done", "unknown"].includes(attempt.state)
			)
				refuse("Only a finished run can be marked as verified");
			if (
				input.action === "release" &&
				!["running", "waiting_input", "verifying"].includes(attempt.state)
			)
				refuse("This run is not in progress");
			ctx.db
				.update(forkAutomationAttempts)
				.set({
					state:
						input.action === "cancel"
							? "cancelled"
							: input.action === "verified"
								? "verified"
								: "unknown",
					...(input.action === "release"
						? {
								error:
									"You stopped tracking this run. The agent may still be working in its workspace.",
							}
						: {}),
					nextAttemptAt: null,
					updatedAt: now,
				})
				.where(eq(forkAutomationAttempts.id, attempt.id))
				.run();
			if (input.action === "release") forkKickAutomations();
			return { id: attempt.id };
		}),
	automationPreview: local.input(id).query(async ({ ctx, input }) => {
		const rule = ownedRule(ctx, input.id);
		const events =
			await forkAutomationSources(ctx)[rule.options.sourceKind](rule);
		const sample = events
			.filter((event) => event.items.length > 0)
			.slice(0, 50);
		return forkPreviewAutomationEvents(ctx, rule, sample, Date.now()).map(
			(item, i) => {
				const key = rule.options.botId ? undefined : sample[i]?.jira?.key;
				return {
					...item,
					jiraKey: key,
					jiraStatus: key
						? forkAutomationStatus(
								ctx,
								rule.connectionId,
								key,
								forkJiraStart(rule),
							)
						: undefined,
				};
			},
		);
	}),
	automationRunNow: local
		.input(
			id.extend({
				taskKey: z
					.string()
					.regex(/^[A-Za-z][A-Za-z0-9_]*-\d+$/)
					.optional(),
				/** A Sentry error: its ID or its address. */
				reference: z.string().trim().min(1).max(2000).optional(),
				title: z.string().trim().min(1).max(300).optional(),
				details: z.string().trim().max(20_000).optional(),
				dryRun: z.boolean().default(false),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			const rule = ownedRule(ctx, input.id);
			const event = await manualEvent(ctx, rule, input);
			if (input.dryRun) {
				return {
					dryRun: true as const,
					jiraStatus:
						event.jira && !rule.options.botId
							? forkAutomationStatus(
									ctx,
									rule.connectionId,
									event.jira.key,
									forkJiraStart(rule),
								)
							: undefined,
					title: event.title,
					prompt: forkAutomationPrompt(rule, event),
					workspaceId: event.workspaceId,
				};
			}
			const { botId } = rule.options;
			if (botId) {
				checkBot(ctx, botId);
				const eventId = forkQueueBotAutomationEvent(ctx, rule, event, {
					now: Date.now(),
					manual: true,
				});
				forkBotsOfHost()?.advance(botId);
				return { dryRun: false as const, attemptId: eventId, botId };
			}
			if (rule.options.flow) {
				if (forkFlowTaken(ctx, rule, event))
					throw new TRPCError({
						code: "CONFLICT",
						message: "A flow already works on this",
					});
				const run = forkCreateFlowRun(ctx, rule, event, {
					now: Date.now(),
					manual: true,
				});
				forkFlowsOfHost()?.advance(run.id);
				return { dryRun: false as const, attemptId: run.id, flowRunId: run.id };
			}
			const attemptId = forkQueueAutomationEvent(ctx, rule, event, {
				now: Date.now(),
				manual: true,
			});
			forkKickAutomations();
			return { dryRun: false as const, attemptId };
		}),
	automationSettings: local.query(({ ctx }) => forkAutomationLimits(ctx)),
	automationSaveSettings: local
		.input(
			z.object({
				maxRunning: z.number().int().min(1).max(10),
				maxPerProject: z.number().int().min(1).max(10),
			}),
		)
		.mutation(({ ctx, input }) => {
			ctx.db
				.insert(forkAutomationSettings)
				.values({ scope: ctx.organizationId, ...input })
				.onConflictDoUpdate({
					target: forkAutomationSettings.scope,
					set: input,
				})
				.run();
			forkKickAutomations();
			return { ok: true };
		}),
};
