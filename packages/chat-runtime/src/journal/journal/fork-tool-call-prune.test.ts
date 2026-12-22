import { expect, test } from "bun:test";
import { emptySnapshot, reduceMany } from "@superset/chat/core";
import type { DurableEvent } from "@superset/chat/protocol";
import { asc } from "drizzle-orm";
import { chatJournal } from "../../db";
import { readSince } from "../../replay";
import { agentMessage } from "../../testing/fixtures";
import { createTestRuntime } from "../../testing/testRuntime";
import { pruneStoredToolCalls } from "./fork-tool-call-prune";

const SESSION = "session-1";
const init = { sessionId: SESSION, scopeId: "workspace-1", harness: "fake" };

const call = (id: string, status: string, output: string): DurableEvent =>
	({
		type: "item",
		turnId: "turn-1",
		item: {
			id,
			kind: "tool_call",
			startedAtMs: 1,
			title: "Run",
			toolKind: "execute",
			toolName: "Bash",
			status,
			content: [{ type: "text", text: output }],
			rawOutput: output,
		},
	}) as DurableEvent;
const message = (id: string): DurableEvent => ({
	type: "item",
	item: agentMessage(id, id),
	turnId: "turn-1",
});
const EVENTS = [
	message("before"),
	call("a", "running", "1"),
	call("a", "running", "1 2"),
	call("b", "running", "x"),
	message("between"),
	call("a", "running", "1 2 3"),
	call("b", "running", "x y"),
	call("b", "running", "x y z"),
	call("a", "completed", "1 2 3 4"),
	message("after"),
];

function record(keep: boolean) {
	const runtime = createTestRuntime({ forkKeepLatestSessionEvent: keep });
	const { epoch } = runtime.journal.open(init);
	for (const event of EVENTS) runtime.journal.append(SESSION, event);
	const seqs = () =>
		runtime.db
			.select({ seq: chatJournal.seq })
			.from(chatJournal)
			.orderBy(asc(chatJournal.seq))
			.all()
			.map((row) => row.seq);
	const replay = (seq = 0) => {
		const read = readSince(runtime.db, SESSION, { epoch, seq });
		if (!read.ok) throw new Error(read.reset);
		return [...reduceMany(emptySnapshot(), read.envelopes).items.values()];
	};
	return { runtime, seqs, replay };
}

test("a settled tool call keeps its first and newest snapshot and replays the same", async () => {
	const full = record(false);
	const live = record(true);
	const expected = full.replay();
	expect(expected.map((stored) => stored.item.id)).toEqual([
		"before",
		"a",
		"b",
		"between",
		"after",
	]);
	expect(live.seqs()).toEqual([1, 2, 4, 5, 7, 8, 9, 10]);
	expect(live.replay()).toEqual(expected);

	expect(await pruneStoredToolCalls(full.runtime.db, async () => {})).toBe(2);
	expect(full.seqs()).toEqual(live.seqs());
	expect(full.replay()).toEqual(expected);
	expect(await pruneStoredToolCalls(full.runtime.db, async () => {})).toBe(0);

	// A client that stopped inside the removed range still gets the final call.
	expect(
		full.replay(3).find((stored) => stored.item.id === "a")?.item,
	).toMatchObject({ status: "completed", rawOutput: "1 2 3 4" });
});

test("a call updated again after it settled keeps only the newest result", () => {
	const { runtime, seqs, replay } = record(true);
	runtime.journal.append(SESSION, call("a", "completed", "late"));
	expect(seqs()).toEqual([1, 2, 4, 5, 7, 8, 10, 11]);
	expect(replay()[1]?.item).toMatchObject({ id: "a", rawOutput: "late" });
	runtime.journal.forget(SESSION);
	expect(runtime.journal.open(init).lastSeq).toBe(11);
});
