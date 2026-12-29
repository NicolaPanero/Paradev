import { afterEach, beforeEach, expect, test } from "bun:test";
import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	MAX_ATTACHMENT_BYTES,
	MAX_INLINE_ATTACHMENT_BYTES,
} from "@superset/shared/attachment-limits";
import { WORKSPACE_ATTACHMENTS_DIR } from "@superset/shared/workspace-attachments";
import { createAttachmentResolver } from "../chat-v3/resolveAttachment";
import {
	resolveAttachmentPath,
	writeAttachment,
} from "../trpc/router/attachments/storage";
import { forkAttachmentsRouter } from "../trpc/router/fork-attachments";
import type { HostServiceContext } from "../types";
import {
	FORK_UPLOAD_CHUNK_BYTES,
	forkBeginUpload,
	forkFinishUploadInWorktree,
	forkUploadsRoot,
} from "./fork-attachment-upload";

let base: string;
beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "fork-attachment-upload-"));
	process.env.HOST_MANIFEST_DIR = join(base, "host");
});
afterEach(() => {
	rmSync(base, { recursive: true, force: true });
	delete process.env.HOST_MANIFEST_DIR;
});

const caller = () =>
	forkAttachmentsRouter.createCaller({
		isAuthenticated: true,
	} as unknown as HostServiceContext);
const encode = (text: string) => Buffer.from(text).toString("base64");
const upload = { mediaType: "text/csv", originalFilename: "dump.csv" };

test("pieces become one stored attachment, also when a piece arrives twice", async () => {
	const host = caller();
	const { uploadId, chunkBytes } = await host.beginUpload({
		...upload,
		sizeBytes: 10,
	});
	expect(chunkBytes).toBe(FORK_UPLOAD_CHUNK_BYTES);
	await host.appendUpload({ uploadId, offset: 0, data: encode("01234") });
	await expect(host.finishUpload({ uploadId })).rejects.toThrow("5 of 10");
	await expect(
		host.appendUpload({ uploadId, offset: 7, data: encode("789") }),
	).rejects.toThrow("Expected offset 5");
	await expect(
		host.appendUpload({ uploadId, offset: 5, data: encode("567890") }),
	).rejects.toThrow("Invalid chunk");
	await host.appendUpload({ uploadId, offset: 0, data: encode("01234") });
	expect(
		await host.appendUpload({ uploadId, offset: 5, data: encode("56789") }),
	).toEqual({ receivedBytes: 10 });

	const stored = await host.finishUpload({ uploadId });
	expect(stored).toMatchObject({ ...upload, sizeBytes: 10 });
	const found = resolveAttachmentPath(stored.attachmentId);
	expect(readFileSync(found?.path ?? "", "utf8")).toBe("0123456789");
	expect(readdirSync(forkUploadsRoot())).toEqual([]);
	await expect(host.finishUpload({ uploadId })).rejects.toThrow(
		"Upload not found",
	);
});

test("a file for a terminal lands in the worktree under a free name", async () => {
	const host = caller();
	const send = async () => {
		const { uploadId } = await host.beginUpload({ ...upload, sizeBytes: 3 });
		await host.appendUpload({ uploadId, offset: 0, data: encode("abc") });
		return forkFinishUploadInWorktree(uploadId, base);
	};
	expect(await send()).toEqual({
		path: `${WORKSPACE_ATTACHMENTS_DIR}/dump.csv`,
	});
	const second = await send();
	expect(second.path).toBe(`${WORKSPACE_ATTACHMENTS_DIR}/dump_1.csv`);
	expect(readFileSync(join(base, second.path), "utf8")).toBe("abc");
	expect(existsSync(join(base, WORKSPACE_ATTACHMENTS_DIR, ".gitignore"))).toBe(
		true,
	);
});

test("an upload nobody finished is removed after a day", async () => {
	const old = await forkBeginUpload({ ...upload, sizeBytes: 1 });
	const recent = await forkBeginUpload({ ...upload, sizeBytes: 1 });
	const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
	for (const name of readdirSync(forkUploadsRoot()))
		if (name.startsWith(old.uploadId))
			utimesSync(join(forkUploadsRoot(), name), twoDaysAgo, twoDaysAgo);
	const next = await forkBeginUpload({ ...upload, sizeBytes: 1 });
	const left = new Set(
		readdirSync(forkUploadsRoot()).map((name) => name.split(".")[0]),
	);
	expect(left).toEqual(new Set([recent.uploadId, next.uploadId]));
});

test("a file on this computer is copied from the disk, with no size limit", async () => {
	const host = caller();
	const sourcePath = join(base, "report.csv");
	writeFileSync(sourcePath, "a;b");
	const stored = await host.importLocalFile({
		...upload,
		sourcePath,
		sizeBytes: 3,
	});
	expect(
		readFileSync(
			resolveAttachmentPath(stored?.attachmentId ?? "")?.path ?? "",
			"utf8",
		),
	).toBe("a;b");
	expect(existsSync(sourcePath)).toBe(true);

	for (const other of [
		{ sourcePath, sizeBytes: MAX_ATTACHMENT_BYTES + 1 },
		{ sourcePath: join(base, "missing.csv"), sizeBytes: 3 },
		{ sourcePath: "report.csv", sizeBytes: 3 },
		{ sourcePath: base, sizeBytes: 3 },
	])
		expect(await host.importLocalFile({ ...upload, ...other })).toBeNull();
});

test("an image too large for a message reaches the agent as a file path", async () => {
	const attachmentId = crypto.randomUUID();
	writeAttachment(Buffer.from("png"), {
		attachmentId,
		mediaType: "image/png",
		sizeBytes: MAX_INLINE_ATTACHMENT_BYTES + 1,
		createdAt: 0,
	});
	const resolve = createAttachmentResolver({
		importCloud: async () => [],
		report: () => {},
	});
	const file = await resolve({
		type: "attachment",
		attachmentId,
		name: "scan.png",
		mimeType: "image/png",
	});
	expect(file).toMatchObject({
		mimeType: "application/octet-stream",
		data: "",
	});
	expect(file?.path).toEndWith(`${attachmentId}.png`);
});
