import type {
	ForkFlowAction,
	ForkFlowConfig,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { forkAutomationAttempts } from "../db/fork-schema";
import type { HostServiceContext } from "../types";
import {
	forkAutomationRule,
	forkAutomationRules,
} from "./fork-automation-engine";
import type { ForkAutomationRule } from "./fork-automation-sources";
import { type ForkFlowActionInput, forkActOnFlow } from "./fork-flow-actions";
import { forkFlowMessageReport } from "./fork-flow-report";
import {
	type ForkFlowRun,
	forkCreateFlowRun,
	forkFlowConfig,
	forkFlowOfTicket,
	forkFlowRun,
	forkListFlowRuns,
} from "./fork-flow-runs";
import {
	type ForkFlow,
	type ForkFlowDeps,
	type ForkFlowEnv,
	forkAdvanceFlow,
	forkFlowMayMove,
} from "./fork-flow-steps";
import { forkLinkedTasks } from "./fork-jira-workflow";

/** A run moves at most this many times before other work gets its turn. */
const MOVES = 20;

export interface ForkFlows {
	/** Looks at one run, or at all the open ones, and moves them on. */
	advance: (runId?: string) => void;
	act: (
		runId: string,
		action: ForkFlowAction,
		input: ForkFlowActionInput,
	) => Promise<void>;
	/** Goes on with a run of an automation that has no flow. */
	adopt: (
		rule: ForkAutomationRule,
		attempt: typeof forkAutomationAttempts.$inferSelect,
		config: ForkFlowConfig,
	) => Promise<string>;
	idle: () => Promise<void>;
	stop: () => void;
}

export function createForkFlows(
	ctx: HostServiceContext,
	deps: ForkFlowDeps & {
		/** The commit where the branch of a workspace began. */
		branchPoint: (worktree: string) => Promise<string | null>;
	},
): ForkFlows {
	const jobs = new Map<string, Promise<void>>();
	const again = new Set<string>();
	const aborts = new Map<string, AbortController>();
	const projects = new Map<string, Promise<unknown>>();
	const env: ForkFlowEnv = {
		ctx,
		deps,
		readAt: new Map(),
		signal: (runId) => {
			const controller = aborts.get(runId) ?? new AbortController();
			aborts.set(runId, controller);
			return controller.signal;
		},
		inProject: (projectId, work) => {
			const before = projects.get(projectId) ?? Promise.resolve();
			const next = before.catch(() => {}).then(work);
			projects.set(projectId, next);
			return next;
		},
	};
	const abort = (runId: string) => {
		aborts.get(runId)?.abort();
		aborts.delete(runId);
	};
	const read = (runId: string): ForkFlow | null => {
		const run = forkFlowRun(ctx, runId);
		const rule = run && forkAutomationRule(ctx, run.ruleId);
		const config = forkFlowConfig(rule, run);
		return run && rule && config ? { run, rule, config } : null;
	};
	const work = async (runId: string) => {
		for (let move = 0; move < MOVES && !deps.stopped(); move++) {
			const flow = read(runId);
			if (!flow || !(await forkAdvanceFlow(env, flow))) return;
		}
	};
	const drive = (runId: string) => {
		if (deps.stopped()) return;
		if (jobs.has(runId)) {
			again.add(runId);
			return;
		}
		const job = work(runId)
			.catch((error) =>
				console.warn("[fork-flows] a flow could not go on", error),
			)
			.finally(() => {
				jobs.delete(runId);
				if (again.delete(runId)) drive(runId);
			});
		jobs.set(runId, job);
	};
	return {
		advance: (runId) => {
			if (runId) return drive(runId);
			const rules = forkAutomationRules(ctx).map((rule) => rule.id);
			for (const run of forkListFlowRuns(ctx, rules, 0))
				if (forkFlowMayMove(env, run)) drive(run.id);
		},
		act: async (runId, action, input) => {
			const flow = read(runId);
			if (!flow)
				throw new TRPCError({ code: "NOT_FOUND", message: "Flow not found" });
			await forkActOnFlow(env, flow, action, input);
			abort(runId);
			env.readAt.delete(runId);
			drive(runId);
		},
		adopt: async (rule, attempt, config) => {
			const { workspaceId, terminalId } = attempt;
			const worktree = workspaceId && deps.worktree(workspaceId);
			if (
				attempt.flowRunId ||
				!workspaceId ||
				!worktree ||
				!["agent_done", "verified", "unknown"].includes(attempt.state)
			)
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Only a finished run with its workspace can go on",
				});
			const ticket = forkLinkedTasks(ctx, workspaceId).find(
				(task) => !attempt.target || task.taskId === attempt.target,
			);
			if (ticket && forkFlowOfTicket(ctx, ticket.taskId))
				throw new TRPCError({
					code: "CONFLICT",
					message: "A flow already works on this ticket",
				});
			const messages = terminalId
				? deps.chat({ terminalId, sessionId: null, workspaceId }, "").messages
				: [];
			const report = forkFlowMessageReport(messages);
			const head = await deps.head(worktree);
			const base = (await deps.branchPoint(worktree)) ?? head;
			const changes = base === head ? null : await deps.changes(worktree, base);
			const dirty = await deps.dirty(worktree);
			const kind = changes ? "implement" : "analyze";
			const now = deps.now();
			const run = ctx.db.transaction((): ForkFlowRun => {
				const created = forkCreateFlowRun(
					ctx,
					rule,
					{
						key: `continue:${attempt.id}`,
						target: attempt.target,
						title: attempt.title,
						url: attempt.url,
						workspaceId,
						occurredAt: null,
						context: [attempt.title, attempt.url].filter(Boolean).join("\n"),
						items: [],
					},
					{ now, manual: true, config },
					{
						...(changes
							? { step: "verify" }
							: { step: "implement", state: "waiting", attemptId: attempt.id }),
						ticketId: ticket?.taskId ?? null,
						data: {
							...(ticket ? { ticket } : {}),
							base,
							dirty,
							...(changes ? { changes, phase: "check", repairs: 0 } : {}),
							chats: terminalId
								? { [kind]: { terminalId, sessionId: null } }
								: {},
							reports: { [kind]: report },
						},
					},
				);
				ctx.db
					.update(forkAutomationAttempts)
					.set({
						state: "verified",
						flowRunId: created.id,
						flowTask: kind,
						updatedAt: now,
					})
					.where(eq(forkAutomationAttempts.id, attempt.id))
					.run();
				return created;
			});
			drive(run.id);
			return run.id;
		},
		idle: async () => {
			while (jobs.size) await Promise.all(jobs.values());
		},
		stop: () => {
			for (const runId of aborts.keys()) abort(runId);
		},
	};
}
