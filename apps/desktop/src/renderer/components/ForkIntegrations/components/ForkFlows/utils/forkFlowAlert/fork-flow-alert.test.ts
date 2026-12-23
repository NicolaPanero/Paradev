import { expect, test } from "bun:test";
import {
	analyzingRun,
	askFixRun,
	readyRun,
} from "../../components/ForkFlowCard/fixtures";
import { forkFlowAlerts } from "./forkFlowAlert";

const working = { ...analyzingRun, id: "a" };
const asks = { ...askFixRun, id: "a" };

test("the first look only records what already waits", () => {
	expect(forkFlowAlerts(null, [asks]).fresh).toEqual([]);
});

test("a run alerts once when it starts to wait, and again at its next stop", () => {
	const first = forkFlowAlerts(null, [working]);
	const second = forkFlowAlerts(first.seen, [asks]);
	expect(second.fresh).toEqual([asks]);
	const third = forkFlowAlerts(second.seen, [asks]);
	expect(third.fresh).toEqual([]);
	const ready = { ...readyRun, id: "a" };
	expect(forkFlowAlerts(third.seen, [ready]).fresh).toEqual([ready]);
});

test("a question of the agent in its chat alerts too", () => {
	const { seen } = forkFlowAlerts(null, [working]);
	const question = { ...working, agentState: "waiting_input" as const };
	expect(forkFlowAlerts(seen, [question]).fresh).toEqual([question]);
});
