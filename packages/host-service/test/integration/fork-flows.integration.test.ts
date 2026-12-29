import { afterEach, expect, test } from "bun:test";
import {
	FORK_FLOW_PRESETS,
	type ForkFlowConfig,
} from "@superset/shared/fork-integrations";
import { createBasicScenario } from "../helpers/scenarios";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
	for (const dispose of cleanups.splice(0).reverse()) await dispose();
});

const flow: ForkFlowConfig = {
	steps: { ...FORK_FLOW_PRESETS.step_by_step, ticket: "off" },
	ticket: null,
	implementAgent: null,
	reviewAgent: null,
	implementPrompt: null,
	reviewPrompt: null,
	checkCommand: null,
	checkTries: 3,
	targetBranch: null,
	draft: false,
	language: null,
};

test("a flow started by hand works without Jira and Sentry, and an older app keeps its steps", async () => {
	const scenario = await createBasicScenario();
	cleanups.push(scenario.dispose);
	const api = scenario.host.trpc.forkTasks;
	const rule = {
		projectId: scenario.projectId,
		name: "By hand",
		jql: "",
		agent: "claude",
		prompt: "Find the cause",
		options: { sourceKind: "manual" as const },
	};
	const { id } = await api.automationCreate.mutate({
		...rule,
		options: { ...rule.options, flow },
	});
	await api.automationUpdate.mutate({ id, ...rule, name: "Renamed" });
	const [listed] = await api.automationList.query({});
	expect(listed).toMatchObject({
		name: "Renamed",
		enabled: true,
		options: { flow },
	});

	const started = await api.automationRunNow.mutate({
		id,
		title: "The total is wrong",
		details: "It ignores the discount",
	});
	const runId = started.dryRun ? "" : (started.flowRunId ?? "");
	expect(await api.flowRuns.query()).toMatchObject([
		{ id: runId, title: "The total is wrong", step: "analyze" },
	]);
	expect(await api.automationAttempts.query({})).toEqual([]);

	await api.flowAction.mutate({ runId, action: "discard" });
	expect((await api.flowRuns.query())[0]?.state).toBe("discarded");
	expect((await api.automationList.query({}))[0]?.flows).toEqual({
		working: 0,
		waiting: 0,
		stopped: 0,
		ready: 0,
	});
});
