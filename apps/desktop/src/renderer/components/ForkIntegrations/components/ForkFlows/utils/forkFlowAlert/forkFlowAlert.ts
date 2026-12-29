import type { ForkFlowRunView } from "@superset/shared/fork-integrations";

/** Whether a run can only go on, or end, with an action of the user. */
export function forkFlowNeedsUser(run: ForkFlowRunView): boolean {
	return (
		run.state === "waiting" ||
		run.state === "stopped" ||
		run.state === "ready" ||
		(run.state === "working" && run.agentState === "waiting_input")
	);
}

/**
 * The runs that started to need the user since the last look, and what to
 * compare with the next time. The first look only records.
 */
export function forkFlowAlerts(
	seen: ReadonlyMap<string, string> | null,
	runs: ForkFlowRunView[],
) {
	const next = new Map(
		runs
			.filter(forkFlowNeedsUser)
			.map((run) => [run.id, `${run.state}:${run.step}:${run.reason}`]),
	);
	return {
		seen: next,
		fresh: seen
			? runs.filter(({ id }) => next.has(id) && next.get(id) !== seen.get(id))
			: [],
	};
}
