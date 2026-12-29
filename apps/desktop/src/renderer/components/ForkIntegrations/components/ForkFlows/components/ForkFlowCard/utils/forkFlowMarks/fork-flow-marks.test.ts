import { expect, test } from "bun:test";
import { FORK_FLOW_PRESETS } from "@superset/shared/fork-integrations";
import { forkFlowMarks } from "./forkFlowMarks";

const run = {
	sourceKind: "sentry",
	steps: FORK_FLOW_PRESETS.approve_fix,
	step: "implement",
	state: "waiting",
	ticket: null,
	pullRequest: null,
} as Parameters<typeof forkFlowMarks>[0];
const marks = (patch: Partial<typeof run>) =>
	forkFlowMarks({ ...run, ...patch }).map(
		({ step, mark }) => `${step} ${mark}`,
	);

test("a run shows what is done, what it skipped and what waits", () => {
	expect(marks({})).toEqual([
		"ticket skipped",
		"analyze done",
		"implement waiting",
		"verify next",
		"pull_request next",
		"merge next",
	]);
});

test("a Jira run has no ticket step, and one without a pull request has no merge", () => {
	expect(
		marks({
			sourceKind: "jira",
			steps: { ...run.steps, pull_request: "off" },
			step: "verify",
			state: "ready",
		}),
	).toEqual(["analyze done", "implement done", "verify done"]);
});

test("the merge waits for the user until the pull request is merged", () => {
	const ready = { step: "pull_request", state: "ready" } as const;
	expect(marks(ready).at(-1)).toBe("merge waiting");
	const pullRequest = { state: "merged" } as (typeof run)["pullRequest"];
	expect(marks({ ...ready, state: "done", pullRequest }).at(-1)).toBe(
		"merge done",
	);
});
