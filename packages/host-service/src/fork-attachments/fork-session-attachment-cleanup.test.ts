import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ChatJournal } from "@superset/chat-runtime";
import { createBunChatDb } from "@superset/chat-runtime/testing";
import {
	getAttachmentDir,
	writeAttachment,
} from "../trpc/router/attachments/storage";
import { forkCleanupSessionAttachments } from "./fork-session-attachment-cleanup";

test("session cleanup removes exclusive uploads and preserves uploads referenced by another workspace", () => {
	const root = mkdtempSync(join(tmpdir(), "fork-session-attachments-"));
	const db = createBunChatDb({ dataDir: root });
	try {
		const journal = new ChatJournal(db);
		const sessionId = "deleted-chat";
		const scopeId = "deleted-session";
		const otherChat = "surviving-chat";
		const exclusive = crypto.randomUUID();
		const shared = crypto.randomUUID();
		const unrelated = crypto.randomUUID();
		for (const attachmentId of [exclusive, shared, unrelated]) {
			writeAttachment(
				new Uint8Array([0]),
				{ attachmentId, mediaType: "image/png", sizeBytes: 1, createdAt: 0 },
				root,
			);
		}
		journal.open({ sessionId, scopeId, harness: "test" });
		journal.open({
			sessionId: otherChat,
			scopeId: "other-session",
			harness: "test",
		});
		for (const [id, ids] of [
			[sessionId, [exclusive, shared, "../unrelated"]],
			[otherChat, [shared]],
		] as const) {
			journal.append(id, {
				type: "item",
				turnId: "turn",
				item: {
					kind: "user_message",
					id: "prompt",
					startedAtMs: 1,
					content: ids.map((attachmentId) => ({
						type: "attachment",
						attachmentId,
						name: "image.png",
						mimeType: "image/png",
					})),
				},
			});
		}

		expect(forkCleanupSessionAttachments(db, scopeId, root)).toEqual([]);
		expect(forkCleanupSessionAttachments(db, scopeId, root)).toEqual([]);
		expect(existsSync(getAttachmentDir(exclusive, root))).toBe(false);
		expect(existsSync(getAttachmentDir(shared, root))).toBe(true);
		expect(existsSync(getAttachmentDir(unrelated, root))).toBe(true);
	} finally {
		db.$client.close();
		rmSync(root, { force: true, recursive: true });
	}
});
