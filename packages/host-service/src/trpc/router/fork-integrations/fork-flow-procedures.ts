import {
	FORK_FLOW_ACTIONS,
	FORK_FLOW_STEP_MODES,
	type ForkFlowAgent,
	type ForkFlowConfig,
	type ForkFlowStep,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { forkAutomationAttempts } from "../../../db/fork-schema";
import { forkAutomationRule } from "../../../fork-integrations/fork-automation-engine";
import {
	forkCheckChatAgents,
	forkCheckFlowAgents,
} from "../../../fork-integrations/fork-check-agents";
import {
	forkFlowRun,
	forkListFlowRuns,
} from "../../../fork-integrations/fork-flow-runs";
import {
	forkFlowText,
	forkFlowViews,
} from "../../../fork-integrations/fork-flow-view";
import { forkFlowsOfHost } from "../../../fork-integrations/fork-jira-automations";
import type { HostServiceContext } from "../../../types";
import { machineOnlyProcedure } from "../../index";
import { seedDefaultsIfEmpty } from "../settings/agent-configs";
import { forkTicketTargetSchema } from "./fork-sentry-procedures";

export const forkLocalAutomationProcedure = machineOnlyProcedure.use(
	({ ctx, next }) => {
		if (ctx.isLocalCaller === false)
			throw new TRPCError({
				code: "FORBIDDEN",
				message: "Manage Jira automations on the host computer",
			});
		return next({ ctx });
	},
);
const local = forkLocalAutomationProcedure;

export const forkFlowAgentSchema = z.object({
	agent: z.string().min(1).max(200),
	model: z.string().min(1).max(200).optional(),
	effort: z.string().min(1).max(100).optional(),
	ultracode: z.boolean().optional(),
	accountSelection: z.string().min(1).max(500).optional(),
}) satisfies z.ZodType<ForkFlowAgent>;
const agent = forkFlowAgentSchema.nullable();
const prompt = z.string().trim().min(1).max(20_000).nullable();
const step = <Step extends ForkFlowStep>(name: Step) =>
	z.enum(FORK_FLOW_STEP_MODES[name]);

export const forkFlowConfigSchema = z.object({
	steps: z.object({
		ticket: step("ticket"),
		analyze: step("analyze"),
		implement: step("implement"),
		verify: step("verify"),
		pull_request: step("pull_request"),
	}),
	ticket: forkTicketTargetSchema.nullable(),
	implementAgent: agent,
	reviewAgent: agent,
	implementPrompt: prompt,
	reviewPrompt: prompt,
	checkCommand: z.string().trim().min(1).max(2000).nullable(),
	checkTries: z.number().int().min(0).max(10),
	targetBranch: z.string().trim().min(1).max(250).nullable(),
	draft: z.boolean(),
	language: z.string().trim().min(1).max(100).nullable(),
}) satisfies z.ZodType<ForkFlowConfig>;

function hostFlows() {
	const flows = forkFlowsOfHost();
	if (!flows)
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "Paradev is still starting. Try again in a moment.",
		});
	return flows;
}

function ownedRun(ctx: HostServiceContext, runId: string) {
	const run = forkFlowRun(ctx, runId);
	if (!run || !forkAutomationRule(ctx, run.ruleId))
		throw new TRPCError({ code: "NOT_FOUND", message: "Flow not found" });
	return run;
}

const runId = z.object({ runId: z.string().uuid() });

/** Agents whose accounts the app knows, so it can tell if they start. */
const WITH_ACCOUNTS = ["claude", "codex"];

export const forkFlowProcedures = {
	/** The agents that the app can propose for a review: their account works. */
	flowReviewers: local.query(async ({ ctx }) => {
		const agents = seedDefaultsIfEmpty(ctx.db).filter(({ presetId }) =>
			WITH_ACCOUNTS.includes(presetId),
		);
		const works = await Promise.all(
			agents.map(({ id }) =>
				forkCheckChatAgents(ctx, [{ agent: id }]).then(
					() => true,
					() => false,
				),
			),
		);
		return agents.flatMap(({ id }, index) => (works[index] ? [id] : []));
	}),
	flowRuns: local.query(({ ctx }) => forkFlowViews(ctx)),
	/** The whole text an agent wrote in a step. */
	flowText: local
		.input(runId.extend({ kind: z.enum(["analyze", "implement", "review"]) }))
		.query(({ ctx, input }) =>
			forkFlowText(ownedRun(ctx, input.runId).data.reports[input.kind]),
		),
	flowAction: local
		.input(
			runId.extend({
				action: z.enum(FORK_FLOW_ACTIONS),
				note: z.string().trim().max(20_000).optional(),
				ticket: z
					.object({
						summary: z.string().trim().min(1).max(255),
						description: z.string().trim().max(30_000),
					})
					.optional(),
				method: z.string().min(1).max(50).optional(),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			const { id } = ownedRun(ctx, input.runId);
			await hostFlows().act(id, input.action, {
				note: input.note,
				ticket: input.ticket,
				method: input.method,
			});
			return { ok: true };
		}),
	/** Goes on with a finished run of an automation, step by step. */
	flowAdopt: local
		.input(
			z.object({
				attemptId: z.string().uuid(),
				/** For an automation that is not a flow. */
				config: forkFlowConfigSchema,
			}),
		)
		.mutation(async ({ ctx, input }) => {
			const attempt = ctx.db
				.select()
				.from(forkAutomationAttempts)
				.where(eq(forkAutomationAttempts.id, input.attemptId))
				.get();
			const rule = attempt && forkAutomationRule(ctx, attempt.ruleId);
			if (!attempt || !rule)
				throw new TRPCError({ code: "NOT_FOUND", message: "Run not found" });
			await forkCheckFlowAgents(ctx, input.config);
			return { runId: await hostFlows().adopt(rule, attempt, input.config) };
		}),
};

/** Open flows of each automation, by state. */
export function forkFlowCounts(ctx: HostServiceContext, ruleIds: string[]) {
	const counts = new Map<
		string,
		{ working: number; waiting: number; stopped: number; ready: number }
	>(
		ruleIds.map((id) => [id, { working: 0, waiting: 0, stopped: 0, ready: 0 }]),
	);
	for (const run of forkListFlowRuns(ctx, ruleIds, 0)) {
		const count = counts.get(run.ruleId);
		if (count && run.state in count) count[run.state as keyof typeof count]++;
	}
	return counts;
}
