import { afterEach, expect, test } from "bun:test";
import { FORK_FLOW_PRESETS } from "@superset/shared/fork-integrations";
import { eq } from "drizzle-orm";
import {
	forkFlowFixture,
	pullRequest,
	sentryEvent,
} from "../../test/helpers/fork-flow-fixture";
import { forkAutomationAttempts } from "../db/fork-schema";

const open: ReturnType<typeof forkFlowFixture>[] = [];
function fixture(...args: Parameters<typeof forkFlowFixture>) {
	const created = forkFlowFixture(...args);
	open.push(created);
	return created;
}
afterEach(() => {
	for (const { sqlite } of open.splice(0)) sqlite.close();
});

const READY = { status: "ready", confidence: "high", summary: "Date is null" };
const DONE = { status: "done", summary: "Checks the date", title: "Fix" };
const APPROVED = { status: "approved" };
const auto = { steps: FORK_FLOW_PRESETS.full_auto };

test("a flow asks for the ticket and the fix, then opens the pull request", async () => {
	const { act, answer, attempt, look, run, start, world } = fixture();
	const id = await start();
	expect(run()).toMatchObject({ state: "waiting", step: "ticket" });
	expect(run().data.draft?.summary).toBe("Date is null");

	await act(id, "approve", {
		ticket: { summary: "Booking without a date", description: "Fix it" },
	});
	expect(run()).toMatchObject({
		state: "working",
		step: "analyze",
		ticketId: "501",
		data: { ticket: { key: "APP-501", title: "Booking without a date" } },
	});
	await answer(READY);
	expect(run()).toMatchObject({ state: "waiting", step: "implement" });

	await act(id, "approve", { note: "Add a test" });
	expect(attempt()).toMatchObject({
		flowTask: "implement",
		continueTerminalId: "chat-analyze",
		manual: true,
	});
	world.head = "c1";
	await answer(DONE);
	expect(world.calls).toContain("make test");
	expect(attempt()).toMatchObject({
		flowTask: "review",
		continueTerminalId: null,
	});
	await answer(APPROVED);
	expect(run()).toMatchObject({ state: "ready", step: "pull_request" });
	expect(run().data.pullRequest?.number).toBe(7);

	world.pullRequest = pullRequest("merged");
	await look(61);
	expect(run().state).toBe("done");
});

test("the user merges from the flow, which follows a merge that takes time", async () => {
	const { act, answer, look, run, start, world } = fixture(auto);
	const id = await start();
	await answer(READY);
	world.head = "c1";
	await answer(DONE);
	await answer(APPROVED);
	world.pullRequest = pullRequest("open");
	await act(id, "merge", { method: "squash" });
	expect(world.calls).toContain("merge squash");
	expect(run().state).toBe("ready");
	world.pullRequest = pullRequest("merged");
	await look(61);
	expect(run()).toMatchObject({
		state: "done",
		data: { pullRequest: { state: "merged" } },
	});
});

test("a full auto flow asks nothing, but stops on an analysis that is not sure", async () => {
	const { act, answer, attempt, run, start } = fixture(auto);
	const id = await start();
	expect(run()).toMatchObject({ step: "analyze", ticketId: "501" });
	await answer({ ...READY, confidence: "medium" });
	expect(run()).toMatchObject({ state: "stopped", reason: "not_sure" });
	await act(id, "continue", {});
	expect(attempt()).toMatchObject({ flowTask: "implement", state: "queued" });
});

test("a failed check goes back to the agent, then stops the flow", async () => {
	const { answer, attempt, run, start, world } = fixture(auto);
	world.checks = [
		{ ok: false, output: "1 failed" },
		{ ok: false, output: "1 failed" },
		{ ok: false, output: "still failed" },
	];
	await start();
	await answer(READY);
	world.head = "c1";
	await answer(DONE);
	expect(attempt()).toMatchObject({
		flowTask: "implement",
		continueTerminalId: "chat-analyze",
	});
	expect(attempt().prompt).toContain("1 failed");
	await answer(DONE);
	await answer(DONE);
	expect(run()).toMatchObject({
		state: "stopped",
		step: "verify",
		reason: "check_failed",
		data: { checks: { ok: false, output: "still failed", repairs: 2 } },
	});
});

test("work that is not committed goes back to the agent", async () => {
	const { answer, attempt, run, start, world } = fixture(auto);
	world.dirty = ["setup.log"];
	await start();
	await answer(READY);
	world.dirty = ["setup.log", "a.ts"];
	await answer(DONE);
	expect(attempt().prompt).toContain("- a.ts");
	expect(attempt().prompt).not.toContain("setup.log");
	world.dirty = ["setup.log"];
	await answer(DONE);
	expect(run()).toMatchObject({ state: "stopped", reason: "no_commits" });
});

test("a missing result is asked for once", async () => {
	const { answer, attempt, look, run, start } = fixture(auto);
	await start();
	await answer("I think that the date is null.");
	expect(run().state).toBe("working");
	await look(61);
	expect(attempt()).toMatchObject({
		state: "queued",
		continueTerminalId: "chat-analyze",
	});
	await answer("As I said.");
	await look(61);
	expect(run()).toMatchObject({ state: "stopped", reason: "no_report" });
	expect(run().data.reports.analyze?.message).toBe(
		"I think that the date is null.",
	);
});

test("a flow waits longer for an agent with work in the background", async () => {
	const { answer, attempt, look, start, world } = fixture(auto);
	await start();
	world.busy = true;
	await answer("The tests run.");
	await look(120);
	expect(attempt().state).toBe("agent_done");
});

test("an analysis that changed files stops the flow", async () => {
	const { act, answer, launch, run, start, world } = fixture();
	await act(await start(), "skip", {});
	launch();
	world.dirty = ["a.ts"];
	await answer(READY);
	expect(run()).toMatchObject({
		state: "stopped",
		reason: "files_changed",
		detail: "a.ts",
	});
});

test("a serious problem in the review stops the flow and can go back", async () => {
	const { act, answer, attempt, run, start, world } = fixture({
		...auto,
		checkCommand: null,
	});
	const id = await start();
	await answer(READY);
	world.head = "c1";
	await answer(DONE);
	await answer({
		status: "approved",
		findings: [{ blocking: true, text: "Wrong time zone", file: "a.ts" }],
	});
	expect(run()).toMatchObject({ state: "stopped", reason: "review_failed" });
	await act(id, "changes", {});
	expect(run().step).toBe("implement");
	expect(attempt().prompt).toContain("a.ts: Wrong time zone");
	expect(attempt()).toMatchObject({ continueTerminalId: "chat-analyze" });
});

test("a result the user got in the chat moves a stopped flow on", async () => {
	const { answer, block, look, run, say, start, world } = fixture(auto);
	await start();
	await answer({ status: "needs_info", questions: ["Which time zone?"] });
	expect(run()).toMatchObject({ state: "stopped", reason: "needs_info" });
	world.heardAt.set("chat-analyze", 1);
	await look(1);
	expect(run().state).toBe("stopped");
	say("chat-analyze", block(READY));
	world.heardAt.set("chat-analyze", 2);
	await look(1);
	expect(run()).toMatchObject({ state: "working", step: "implement" });
});

test("discarding a flow stops its agent and its check", async () => {
	const { act, answer, db, launch, run, start, world } = fixture(auto);
	const id = await start();
	const { id: attemptId } = launch();
	await act(id, "discard", {});
	expect(world.interrupted).toEqual(["chat-analyze"]);
	expect(
		db
			.select()
			.from(forkAutomationAttempts)
			.where(eq(forkAutomationAttempts.id, attemptId))
			.get()?.state,
	).toBe("cancelled");

	world.now += 1;
	const second = await start({}, sentryEvent("901"));
	await answer(READY);
	world.head = "c1";
	let aborted = false;
	world.check = (signal) =>
		new Promise((resolve) =>
			signal.addEventListener("abort", () => {
				aborted = true;
				resolve({ ok: true, output: "" });
			}),
		);
	const ending = answer(DONE);
	while (!world.calls.includes("make test")) await Promise.resolve();
	await act(second, "discard", {});
	await ending;
	expect(aborted).toBe(true);
	expect(run(second).state).toBe("discarded");
});

test("a paused flow creates no ticket by itself", async () => {
	const { look, pause, run, start, world } = fixture(auto);
	pause();
	await start();
	expect(world.calls).not.toContain("create ticket");
	expect(run()).toMatchObject({ state: "working", step: "ticket" });
	await look();
	expect(world.calls).not.toContain("create ticket");
});

test("many errors at once wait for the user", async () => {
	const { run, start, world } = fixture(auto);
	for (let i = 0; i < 10; i++) await start({}, sentryEvent(`e${i}`));
	world.now += 1;
	const last = await start({}, sentryEvent("e10"));
	expect(run(last)).toMatchObject({ state: "waiting", step: "ticket" });
});

test("a refused ticket or pull request can be tried again", async () => {
	const { act, answer, look, run, start, world } = fixture(auto);
	world.fail = "create ticket";
	const id = await start();
	expect(run()).toMatchObject({
		state: "stopped",
		reason: "ticket_failed",
		detail: "create ticket refused",
	});
	world.fail = "open pull request";
	await act(id, "retry", {});
	await answer(READY);
	world.head = "c1";
	await answer(DONE);
	await answer(APPROVED);
	expect(run()).toMatchObject({
		state: "stopped",
		reason: "pull_request_failed",
	});
	world.fail = null;
	await act(id, "retry", {});
	expect(run().state).toBe("ready");
	world.pullRequest = pullRequest("closed");
	await look(61);
	expect(run()).toMatchObject({
		state: "stopped",
		reason: "pull_request_closed",
	});
});

test("an agent lost in a restart goes on in its chat", async () => {
	const { act, attempt, db, launch, look, run, start } = fixture(auto);
	const id = await start();
	const { id: attemptId } = launch();
	db.update(forkAutomationAttempts)
		.set({ state: "unknown", error: "Paradev stopped" })
		.where(eq(forkAutomationAttempts.id, attemptId))
		.run();
	await look();
	expect(run()).toMatchObject({
		state: "stopped",
		reason: "to_check",
		detail: "Paradev stopped",
	});
	await act(id, "retry", {});
	expect(attempt()).toMatchObject({
		state: "queued",
		continueTerminalId: "chat-analyze",
	});
	expect(attempt().prompt).toContain("finish the step");
});

test("an old run goes on with its analysis, or with its commits", async () => {
	const { db, flows, rule, run, world } = fixture();
	const saved = (id: string) => {
		const row = db
			.select()
			.from(forkAutomationAttempts)
			.where(eq(forkAutomationAttempts.id, id))
			.get();
		if (!row) throw new Error("no attempt");
		return row;
	};
	db.insert(forkAutomationAttempts)
		.values(
			["a", "b"].map((id) => ({
				id,
				ruleId: "rule",
				eventKey: id,
				title: id,
				prompt: "x",
				workspaceId: "w",
				terminalId: `t-${id}`,
				state: "agent_done" as const,
				createdAt: 1,
				updatedAt: 1,
			})),
		)
		.run();
	world.chats.set("t-a", ["The cause is the date.", "Done."]);
	const config = rule().options.flow;
	if (!config) throw new Error("no flow");
	const first = await flows.adopt(rule(), saved("a"), config);
	await flows.idle();
	expect(run(first)).toMatchObject({
		state: "waiting",
		step: "implement",
		data: { reports: { analyze: { message: "The cause is the date." } } },
	});
	expect(saved("a").state).toBe("verified");

	world.branchPoint = "main0";
	const second = await flows.adopt(rule(), saved("b"), config);
	await flows.idle();
	expect(world.calls).toContain("make test");
	expect(run(second)).toMatchObject({
		state: "working",
		step: "verify",
		data: { base: "main0", phase: "review" },
	});
});
