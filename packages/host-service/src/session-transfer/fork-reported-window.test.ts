import { afterEach, beforeEach, expect, test } from "bun:test";
import {
	type ChatDb,
	type ChatRuntime,
	chatJournal,
	chatSelections,
	chatSessionsLocal,
} from "@superset/chat-runtime";
import { createTestRuntime } from "@superset/chat-runtime/testing";
import {
	reportedContextWindow,
	targetContextWindow,
} from "./fork-reported-window";

let runtime: ChatRuntime;
let db: ChatDb;
beforeEach(() => {
	runtime = createTestRuntime();
	db = runtime.db;
});
afterEach(() => runtime.dispose());

function chat(
	sessionId: string,
	updatedAt: number,
	model: string,
	size: number,
) {
	db.insert(chatSessionsLocal)
		.values({
			sessionId,
			scopeId: "workspace",
			harness: "claude",
			epoch: "epoch",
			status: "idle",
			updatedAt,
		})
		.run();
	db.insert(chatJournal)
		.values({
			sessionId,
			epoch: "epoch",
			seq: 1,
			ts: updatedAt,
			eventJson: JSON.stringify({
				type: "session",
				session: {
					status: "idle",
					harness: "claude",
					configOptions: [{ category: "model", currentValue: model }],
					contextUsage: { used: 10, size },
				},
			}),
		})
		.run();
}

test("the newest report for the model wins, and an unseen model has none", () => {
	chat("old", 1, "opus", 200_000);
	chat("new", 2, "opus", 1_000_000);
	chat("other", 3, "haiku", 150_000);
	expect(reportedContextWindow(db, "claude", "opus")).toBe(1_000_000);
	expect(reportedContextWindow(db, "claude", "sonnet")).toBeUndefined();
	expect(reportedContextWindow(db, "codex", "opus")).toBeUndefined();
});

test("without a model the remembered pick counts, then the newest chat", () => {
	chat("old", 1, "opus", 1_000_000);
	chat("new", 2, "haiku", 200_000);
	expect(reportedContextWindow(db, "claude", null)).toBe(200_000);
	db.insert(chatSelections)
		.values({
			harness: "claude",
			category: "model",
			value: "opus",
			updatedAt: 1,
		})
		.run();
	expect(reportedContextWindow(db, "claude", null)).toBe(1_000_000);
});

test("a failed lookup falls back to the known windows", () => {
	const ctx = {
		db: {
			select: () => {
				throw new Error("unavailable");
			},
		},
		runtime: {},
	} as unknown as Parameters<typeof targetContextWindow>[0];
	expect(
		targetContextWindow(ctx, {
			targetConfigId: "claude",
			targetModelId: "claude-opus",
		}),
	).toBe(200_000);
});
