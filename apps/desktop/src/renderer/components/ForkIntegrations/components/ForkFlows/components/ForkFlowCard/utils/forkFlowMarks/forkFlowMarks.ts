import {
	FORK_FLOW_STEPS,
	type ForkFlowRunView,
	type ForkFlowStep,
} from "@superset/shared/fork-integrations";

export type ForkFlowMark =
	| "done"
	| "skipped"
	| "working"
	| "waiting"
	| "stopped"
	| "next";

/** Where a run is, one mark for each of its steps. The merge is the user's. */
export function forkFlowMarks(
	run: Pick<
		ForkFlowRunView,
		"sourceKind" | "steps" | "step" | "state" | "ticket" | "pullRequest"
	>,
): { step: ForkFlowStep | "merge"; mark: ForkFlowMark }[] {
	const { state, pullRequest } = run;
	const merged = pullRequest?.state === "merged";
	const position = FORK_FLOW_STEPS.indexOf(run.step);
	const open =
		state === "working" || state === "waiting" || state === "stopped";
	const marks = FORK_FLOW_STEPS.filter(
		(step) =>
			run.steps[step] !== "off" &&
			(step !== "ticket" || run.sourceKind !== "jira"),
	).map((step) => {
		const index = FORK_FLOW_STEPS.indexOf(step);
		const past = index < position || state === "ready" || merged;
		const mark: ForkFlowMark = past
			? step === "ticket" && !run.ticket
				? "skipped"
				: "done"
			: index === position && open
				? state
				: "next";
		return { step, mark };
	});
	return run.steps.pull_request === "off"
		? marks
		: [
				...marks,
				{
					step: "merge" as const,
					mark: merged ? "done" : state === "ready" ? "waiting" : "next",
				},
			];
}
