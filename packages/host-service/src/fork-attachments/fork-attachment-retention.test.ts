import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import {
	LEGACY_WORKSPACE_ATTACHMENTS_DIR,
	WORKSPACE_ATTACHMENTS_DIR,
} from "@superset/shared/workspace-attachments";
import { storeAgentImage } from "../chat-v3/agentImages";
import {
	attachmentSweepDays,
	DEFAULT_ATTACHMENT_RETENTION_DAYS,
	readAttachmentRetentionDays,
	sweepAttachmentDirectories,
	touchAttachment,
	writeAttachmentRetentionDays,
} from "./fork-attachment-retention";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 9, 19);
let root: string;

function attachment(
	workspace: string,
	name: string,
	ageDays: number,
	folder = WORKSPACE_ATTACHMENTS_DIR,
) {
	const directory = join(root, workspace, folder);
	mkdirSync(directory, { recursive: true });
	const path = join(directory, name);
	writeFileSync(path, "1234");
	const time = new Date(NOW - ageDays * DAY_MS);
	utimesSync(path, time, time);
	return path;
}

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "fork-attachments-"));
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("attachment retention", () => {
	test("deletes only files older than the retention period", () => {
		const old = attachment("a", "image.png", 31);
		const recent = attachment("a", "image_1.png", 29);
		const ignore = attachment("a", ".gitignore", 400);
		const otherOld = attachment("b", "image-0123456789ab.png", 90);

		const result = sweepAttachmentDirectories(
			[join(root, "a"), join(root, "b"), join(root, "a"), join(root, "none")],
			30,
			NOW,
		);

		expect(result).toEqual({ deleted: 2, freedBytes: 8 });
		expect(existsSync(old)).toBe(false);
		expect(existsSync(otherOld)).toBe(false);
		expect(existsSync(recent)).toBe(true);
		expect(existsSync(ignore)).toBe(true);
	});

	test("also sweeps the folder used before the rename", () => {
		const legacy = LEGACY_WORKSPACE_ATTACHMENTS_DIR;
		const current = attachment("both", "image.png", 31);
		const old = attachment("both", "image.png", 31, legacy);
		const recent = attachment("both", "image_1.png", 29, legacy);
		const ignore = attachment("both", ".gitignore", 400, legacy);
		const legacyOnly = attachment("legacy", "model.stl", 90, legacy);

		const result = sweepAttachmentDirectories(
			[join(root, "both"), join(root, "legacy")],
			30,
			NOW,
		);

		expect(result).toEqual({ deleted: 3, freedBytes: 12 });
		expect(existsSync(current)).toBe(false);
		expect(existsSync(old)).toBe(false);
		expect(existsSync(legacyOnly)).toBe(false);
		expect(existsSync(recent)).toBe(true);
		expect(existsSync(ignore)).toBe(true);
		expect(existsSync(join(root, "legacy", WORKSPACE_ATTACHMENTS_DIR))).toBe(
			false,
		);
	});

	test("drops a chat image reference once its image is deleted", () => {
		const workspace = join(root, "a");
		mkdirSync(workspace);
		const store = (name: string) => {
			const path = join(root, name);
			writeFileSync(path, name);
			const image = storeAgentImage(
				{ kind: "file", path, mimeType: "image/png" },
				workspace,
				{ sessionId: "session", referenceId: name, replaying: false },
			);
			if (!image) throw new Error(`${name} was not stored`);
			return join(workspace, image.path);
		};
		const old = store("old.png");
		const recent = store("recent.png");
		const references = join(
			workspace,
			WORKSPACE_ATTACHMENTS_DIR,
			".image-references",
		);
		expect(readdirSync(references)).toHaveLength(2);
		const time = new Date(Date.now() - 31 * DAY_MS);
		utimesSync(old, time, time);

		const result = sweepAttachmentDirectories([workspace], 30);

		expect(result.deleted).toBe(1);
		const left = readdirSync(references).map((name) =>
			JSON.parse(readFileSync(join(references, name), "utf8")),
		);
		expect(left).toEqual([basename(recent)]);
	});

	test("zero days never deletes", () => {
		const old = attachment("a", "image.png", 4000);
		const legacy = attachment(
			"a",
			"image.png",
			4000,
			LEGACY_WORKSPACE_ATTACHMENTS_DIR,
		);
		expect(sweepAttachmentDirectories([join(root, "a")], 0, NOW)).toEqual({
			deleted: 0,
			freedBytes: 0,
		});
		expect(existsSync(old)).toBe(true);
		expect(existsSync(legacy)).toBe(true);
	});

	test("a reused attachment restarts its period", () => {
		const reused = attachment("a", "image-0123456789ab.png", 60);
		touchAttachment(reused, new Date(NOW));
		sweepAttachmentDirectories([join(root, "a")], 30, NOW);
		expect(statSync(reused).mtimeMs).toBe(NOW);
	});

	test("unreadable settings delete nothing", () => {
		const path = join(root, "attachment-retention.json");
		expect(attachmentSweepDays(path)).toBe(DEFAULT_ATTACHMENT_RETENTION_DAYS);
		writeAttachmentRetentionDays(7, path);
		expect(attachmentSweepDays(path)).toBe(7);
		writeFileSync(path, "{broken");
		expect(attachmentSweepDays(path)).toBe(0);
	});

	test("stores the period and falls back to 30 days", () => {
		const path = join(root, "fork", "attachment-retention.json");
		expect(readAttachmentRetentionDays(path)).toBe(
			DEFAULT_ATTACHMENT_RETENTION_DAYS,
		);
		writeAttachmentRetentionDays(7, path);
		expect(readAttachmentRetentionDays(path)).toBe(7);
		writeFileSync(path, "{broken");
		expect(readAttachmentRetentionDays(path)).toBe(30);
		expect(() => writeAttachmentRetentionDays(-1, path)).toThrow();
	});
});
