import { afterEach, expect, test } from "bun:test";
import {
	forkAgentWatchFixture as agentWatch,
	forkAutomationFixture,
} from "../../test/helpers/fork-automation-fixture";
import { forkJiraAutomations } from "../db/fork-schema";
import { TerminalAgentStore } from "../terminal-agents";
import { forkRecoverAutomations } from "./fork-automation-engine";
import {
	forkAgentWatch,
	forkLiveRunIds,
	forkReconcileAutomations,
} from "./fork-automation-reconcile";

import { startForkJiraAutomations } from "./fork-jira-automations";

const open: ReturnType<typeof forkAutomationFixture>[] = [];
function fixture(overrides = {}) {
	const created = forkAutomationFixture(overrides);
	open.push(created);
	return created;
}
afterEach(() => {
	for (const { sqlite } of open.splice(0)) sqlite.close();
});

test("a chat the user stopped by hand ends its run, although no event is sent", async () => {
	const terminalAgentStore = new TerminalAgentStore();
	const { ctx, attempt, run } = fixture({ terminalAgentStore });
	attempt("a");
	terminalAgentStore.recordChatEvent({
		terminalId: "t-a",
		workspaceId: "w",
		eventType: "Stop",
		agentId: "codex",
		chatSessionId: "chat",
		occurredAt: 1,
	});
	expect(await forkReconcileAutomations(ctx, forkAgentWatch(ctx), 5)).toBe(1);
	expect(run("a")?.state).toBe("agent_done");
});

test("a run whose session closed is released after a grace period", async () => {
	const { ctx, attempt, run } = fixture();
	attempt("a");
	const watch = agentWatch();
	expect(await forkReconcileAutomations(ctx, watch, 1_000)).toBe(0);
	expect(run("a")?.state).toBe("running");
	expect(await forkReconcileAutomations(ctx, watch, 61_000)).toBe(1);
	expect(run("a")).toMatchObject({
		state: "unknown",
		error: "The agent session closed before it reported that it was done.",
	});
});

test("an agent that sends no events keeps its run while its terminal lives", async () => {
	const { ctx, attempt, run } = fixture();
	attempt("a");
	const watch = agentWatch({ terminals: async () => new Set(["t-a"]) });
	await forkReconcileAutomations(ctx, watch, 1_000);
	await forkReconcileAutomations(ctx, watch, 61_000);
	expect(run("a")?.state).toBe("running");
});

test("archiving the workspace releases its run", async () => {
	const { ctx, attempt, run, workspace } = fixture({
		terminalAgentStore: new TerminalAgentStore(),
	});
	workspace("old", { archivedAt: 1 });
	attempt("a", { workspaceId: "old" });
	expect(await forkReconcileAutomations(ctx, forkAgentWatch(ctx), 5)).toBe(1);
	expect(run("a")?.state).toBe("unknown");
});

test("a session resumed in another terminal is still followed", async () => {
	const { ctx, attempt, run } = fixture();
	attempt("a");
	await forkReconcileAutomations(
		ctx,
		agentWatch({ ended: () => true, successor: () => "t-new" }),
		5,
	);
	expect(run("a")).toMatchObject({ state: "running", terminalId: "t-new" });
});

test("a restart keeps runs whose agent still works and gives up the others", async () => {
	const { ctx, attempt, run } = fixture();
	for (const id of ["terminal", "chat", "cut-off", "gone"]) attempt(id);
	const watch = agentWatch({
		terminals: async () => new Set(["t-terminal"]),
		agent: (id) =>
			id === "t-chat" || id === "t-cut-off"
				? {
						chat: true,
						eventType: id === "t-chat" ? "Start" : "Stop",
						occurredAt: 1,
					}
				: undefined,
	});
	forkRecoverAutomations(ctx, 2, await forkLiveRunIds(ctx, watch));
	expect(
		["terminal", "chat", "cut-off", "gone"].map((id) => run(id)?.state),
	).toEqual(["running", "running", "unknown", "unknown"]);
});

test("a terminal agent that stays silent after a restart stops holding a slot", async () => {
	const { ctx, attempt, run } = fixture();
	attempt("a");
	const watch = agentWatch({
		startedAt: 100,
		agent: () => ({ chat: false, eventType: "Start", occurredAt: 50 }),
	});
	expect(await forkReconcileAutomations(ctx, watch, 200)).toBe(0);
	expect(await forkReconcileAutomations(ctx, watch, 100 + 15 * 60_000)).toBe(1);
	expect(run("a")?.state).toBe("unknown");
});

test("the host follows its agents from the start and frees the run at once", async () => {
	const terminalAgentStore = new TerminalAgentStore();
	const { ctx, db, attempt, run } = fixture({ terminalAgentStore });
	db.update(forkJiraAutomations).set({ enabled: false }).run();
	attempt("a");
	const chat = (eventType: string) =>
		terminalAgentStore.recordChatEvent({
			terminalId: "t-a",
			workspaceId: "w",
			eventType,
			agentId: "codex",
			chatSessionId: "chat",
			occurredAt: 1,
		});
	chat("Start");
	const stop = startForkJiraAutomations(ctx);
	try {
		await Bun.sleep(0);
		expect(run("a")?.state).toBe("running");
		chat("Stop");
		await Bun.sleep(0);
		expect(run("a")?.state).toBe("agent_done");
	} finally {
		await stop();
	}
	expect(terminalAgentStore.listenerCount("change")).toBe(0);
});
