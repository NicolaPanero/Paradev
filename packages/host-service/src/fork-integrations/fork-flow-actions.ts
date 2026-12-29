import type {
	ForkFlowAction,
	ForkFlowReportKind,
	ForkFlowStep,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import {
	FORK_FLOW_GO_ON_REQUEST,
	forkFlowFindingsNote,
	forkFlowNoteRequest,
} from "./fork-flow-prompts";
import {
	type ForkFlowRun,
	forkCloseFlowAttempts,
	forkSaveFlowRun,
	forkStepsAfter,
} from "./fork-flow-runs";
import {
	type ForkFlow,
	type ForkFlowEnv,
	forkEnterFlowStep,
	forkQueueFlowTurn,
	forkReadFlowChanges,
} from "./fork-flow-steps";

/** What the user can do with a run now, the main action first. */
export function forkFlowActions(run: ForkFlowRun): ForkFlowAction[] {
	const { step, reason } = run;
	const { pullRequest } = run.data;
	switch (run.state) {
		case "working":
			return ["discard"];
		case "waiting":
			switch (step) {
				case "ticket":
					return ["approve", "approve_all", "skip", "discard"];
				case "analyze":
					return ["approve", "approve_all", "discard"];
				case "implement":
					return ["approve", "approve_all", "changes", "complete", "discard"];
				default:
					return ["approve", "changes", "complete", "discard"];
			}
		case "ready":
			return [
				...(pullRequest?.state === "open" && !pullRequest.isDraft
					? (["merge"] as const)
					: []),
				"changes",
				"complete",
				"discard",
			];
		case "stopped":
			break;
		default:
			return [];
	}
	if (step === "ticket") return ["retry", "skip", "discard"];
	if (step === "pull_request")
		return ["retry", "changes", "complete", "discard"];
	const chat = run.data.chats[step === "analyze" ? "analyze" : "implement"];
	const answers: ForkFlowAction[] = chat ? ["changes"] : [];
	const passes: ForkFlowAction[] =
		step === "analyze" && !run.data.reports.analyze ? [] : ["continue"];
	const rest: ForkFlowAction[] = ["complete", "discard"];
	switch (reason) {
		case "needs_info":
		case "not_finished":
		case "review_failed":
			return [...answers, ...passes, ...rest];
		case "no_change":
			return ["complete", ...answers, ...passes, "discard"];
		case "not_sure":
			return [...passes, ...answers, ...rest];
		case "launch_failed":
			return ["retry", ...rest];
		default:
			return ["retry", ...answers, ...passes, ...rest];
	}
}

export interface ForkFlowActionInput {
	note?: string;
	ticket?: { summary: string; description: string };
	/** How the service merges the pull request. */
	method?: string;
}

const CLEAR = { reason: null, detail: null };

function allowed(run: ForkFlowRun, steps: ForkFlowStep[]): ForkFlowStep[] {
	return [...new Set([...run.data.approved, ...steps])];
}

async function apply(
	env: ForkFlowEnv,
	flow: ForkFlow,
	action: ForkFlowAction,
	input: ForkFlowActionInput,
): Promise<boolean> {
	const { run } = flow;
	const { ctx, deps } = env;
	const { step } = run;
	const note = input.note?.trim();
	const save = (patch: Parameters<typeof forkSaveFlowRun>[2]) =>
		!!forkSaveFlowRun(ctx, run, patch, deps.now());
	switch (action) {
		case "merge": {
			const pullRequest = await deps.mergePullRequest(flow, input.method);
			save({
				state: pullRequest.state === "merged" ? "done" : "ready",
				data: { pullRequest },
			});
			return true;
		}
		case "approve":
		case "approve_all":
			return save({
				...CLEAR,
				state: "working",
				...(step === "implement" ? { attemptId: null } : {}),
				data: {
					approved: allowed(
						run,
						action === "approve" ? [step] : [step, ...forkStepsAfter(step)],
					),
					...(input.ticket ? { draft: input.ticket } : {}),
					...(note ? { note } : {}),
				},
			});
		case "skip":
			return forkEnterFlowStep(env, flow, "analyze");
		case "changes": {
			const review = run.data.reports.review;
			const text =
				note ||
				(run.reason === "review_failed" && review
					? forkFlowFindingsNote(review)
					: "");
			if (!text)
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Write what to change",
				});
			const kind: ForkFlowReportKind =
				step === "analyze" || (step === "implement" && run.state === "waiting")
					? "analyze"
					: "implement";
			return forkQueueFlowTurn(env, flow, kind, {
				request: forkFlowNoteRequest(kind, text),
				manual: true,
				patch: { step: kind, data: { repairs: 0 } },
			});
		}
		case "retry":
			if (step === "ticket" || step === "pull_request")
				return save({
					...CLEAR,
					state: "working",
					data: { approved: allowed(run, [step]), ticketSent: false },
				});
			if (step === "verify")
				return save({
					...CLEAR,
					state: "working",
					attemptId: null,
					data: {
						repairs: 0,
						changes: (await forkReadFlowChanges(env, run)) ?? run.data.changes,
					},
				});
			if (run.reason === "files_changed" || run.reason === "no_commits")
				return save({ ...CLEAR, state: "working", data: { repairs: 0 } });
			return forkQueueFlowTurn(env, flow, step, {
				manual: true,
				...(run.data.chats[step] && run.reason !== "launch_failed"
					? { request: FORK_FLOW_GO_ON_REQUEST }
					: {}),
			});
		case "continue": {
			if (step === "analyze")
				return forkEnterFlowStep(env, flow, "implement", {
					approved: allowed(run, ["implement"]),
				});
			const changes = await forkReadFlowChanges(env, run);
			if (!changes)
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: "There are no commits to go on with yet",
				});
			if (step === "implement")
				return forkEnterFlowStep(env, flow, "verify", { changes });
			return run.data.phase === "review"
				? forkEnterFlowStep(env, flow, "pull_request", { changes })
				: save({
						...CLEAR,
						state: "working",
						attemptId: null,
						data: { changes, phase: "review" },
					});
		}
		case "complete":
		case "discard": {
			const ended = save({
				...CLEAR,
				state: action === "complete" ? "done" : "discarded",
			});
			if (ended)
				for (const attempt of forkCloseFlowAttempts(ctx, run.id, deps.now()))
					if (attempt.terminalId) deps.interrupt(attempt.terminalId);
			return ended;
		}
	}
}

export async function forkActOnFlow(
	env: ForkFlowEnv,
	flow: ForkFlow,
	action: ForkFlowAction,
	input: ForkFlowActionInput,
): Promise<void> {
	if (!forkFlowActions(flow.run).includes(action))
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "The flow moved on. Look at it again.",
		});
	if (!(await apply(env, flow, action, input)))
		throw new TRPCError({
			code: "CONFLICT",
			message: "The flow moved on. Look at it again.",
		});
}
