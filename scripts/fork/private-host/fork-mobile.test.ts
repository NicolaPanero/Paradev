import { expect, test } from "bun:test";
import {
	fileLimit,
	Timeline,
	uploadFiles,
	uploadType,
	validateFiles,
} from "./runtime/mobile.js";

test("text updates touch only the active row and final journal entries replace deltas", () => {
	const view = new Timeline();
	for (let i = 1; i <= 200; i++) {
		view.apply({
			cursor: { epoch: 1, seq: i },
			event: { item: { id: String(i), kind: "agent_message", text: "A" } },
		});
	}
	view.dirty.clear();
	for (let i = 0; i < 60; i++)
		view.apply({ delta: { type: "text", itemId: "200", append: "B" } });
	expect([...view.dirty]).toEqual(["200"]);
	expect(view.items.get("200").text).toBe(`A${"B".repeat(60)}`);
	expect(view.label).toBe("Writing…");
	const event = { item: { id: "200", kind: "agent_message", text: "Final" } };
	view.apply({ cursor: { epoch: 1, seq: 201 }, event });
	view.dirty.clear();
	view.apply({ cursor: { epoch: 1, seq: 201 }, event });
	view.apply({
		cursor: { epoch: 1, seq: 200 },
		event: { item: { ...event.item, text: "stale" } },
	});
	expect(view.dirty.size).toBe(0);
	expect(view.items.get("200").text).toBe("Final");
	expect(view.writing).toBeNull();
	expect(view.cursor).toEqual({ epoch: 1, seq: 201 });
});
test("turn events drive progress, approvals and stop availability", () => {
	const view = new Timeline();
	const turn = { id: "t", startedAtMs: 10, status: "running" };
	view.waiting = true;
	expect(view.label).toBe("Waiting for agent…");
	view.apply({ event: { turn } });
	expect(view.running).toBe(true);
	expect(view.label).toBe("Working…");
	view.apply({
		event: {
			item: {
				kind: "tool_call",
				title: "Read files",
				status: "running",
				id: "a",
			},
		},
	});
	expect(view.label).toBe("Read files");
	const approval = { kind: "approval_request", status: "pending", id: "b" };
	view.apply({ event: { item: approval } });
	expect(view.label).toBe("Approval needed");
	view.apply({ event: { item: { ...approval, status: "accepted" } } });
	expect(view.label).toBe("Read files");
	view.apply({ event: { turn: { ...turn, status: "interrupted" } } });
	expect(view.running).toBe(false);
	expect(view.label).toBe("Stopped");
	view.apply({ event: { turn: { ...turn, id: "old", startedAtMs: 2 } } });
	expect(view.running).toBe(false);
});
test("file limits apply across picks and reject a batch before upload", () => {
	const file = { size: fileLimit, name: "photo.jpg" };
	expect(() => validateFiles([], Array(10).fill(file))).not.toThrow();
	expect(() => validateFiles([file], Array(10).fill(file))).toThrow("10 files");
	expect(() =>
		validateFiles([], [file, { ...file, size: fileLimit + 1 }]),
	).toThrow("8 MiB");
	expect(() => validateFiles([], [{ ...file, size: 0 }])).toThrow("empty");
});
test("retry preserves order and skips finished uploads even with duplicate file names", async () => {
	const entries = [1, 2, 3].map((size) => ({
		file: { size, name: "screenshot.png" },
	}));
	const sent: number[] = [];
	const upload = async (file: { size: number }) => {
		sent.push(file.size);
		if (sent.length === 2) throw Error("offline");
		return { attachmentId: String(file.size), mediaType: "image/png" };
	};
	const progress: number[] = [];
	const send = () =>
		uploadFiles(entries, upload, (i: number) => progress.push(i));
	await expect(send()).rejects.toThrow("offline");
	const result = await send();
	expect(sent).toEqual([1, 2, 2, 3]);
	expect(progress).toEqual([0, 1, 1, 2]);
	expect(
		result.map((part: { attachmentId: string }) => part.attachmentId),
	).toEqual(["1", "2", "3"]);
});

test("send non-inline images and unknown formats as files the agent can read by path", () => {
	for (const type of ["", "image/heic", "image/svg+xml", "image/tiff"]) {
		expect(uploadType({ type })).toBe("application/octet-stream");
	}
	for (const type of [
		"application/pdf",
		"application/zip",
		"text/plain",
		"image/jpeg",
		"image/webp",
	]) {
		expect(uploadType({ type })).toBe(type);
	}
});
