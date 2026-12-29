import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
	copyFile,
	mkdir,
	open,
	readdir,
	readFile,
	rename,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import {
	MAX_ATTACHMENT_BYTES,
	MAX_INLINE_ATTACHMENT_BYTES,
} from "@superset/shared/attachment-limits";
import { WORKSPACE_ATTACHMENTS_DIR } from "@superset/shared/workspace-attachments";
import { ensureWorkspaceAttachmentsDir } from "@superset/shared/workspace-attachments-dir";
import { TRPCError } from "@trpc/server";
import mimeTypes from "mime-types";
import { z } from "zod";
import type { AttachmentUploadResult } from "../trpc/router/attachments";
import { claimFileName } from "../trpc/router/attachments";
import {
	type AttachmentMetadata,
	getAttachmentsRoot,
	prepareAttachmentTarget,
	writeAttachmentMetadata,
} from "../trpc/router/attachments/storage";
import { forkDeleteAttachment } from "./fork-delete-attachment";

export const FORK_UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024;
const STALE_UPLOAD_MS = 24 * 60 * 60 * 1000;
const FILE_MEDIA_TYPE = "application/octet-stream";

export const forkUploadSchema = z.object({
	mediaType: z.string(),
	originalFilename: z.string().optional(),
	sizeBytes: z.number().int().positive().max(MAX_ATTACHMENT_BYTES),
});
type ForkUpload = z.infer<typeof forkUploadSchema>;

/** Beside the store, not inside it: same volume, and the store's sweep never sees it. */
export function forkUploadsRoot(): string {
	return join(dirname(getAttachmentsRoot()), "fork-attachment-uploads");
}

const partPath = (uploadId: string) =>
	join(forkUploadsRoot(), `${uploadId}.part`);
const infoPath = (uploadId: string) =>
	join(forkUploadsRoot(), `${uploadId}.json`);

function errnoOf(error: unknown): string | undefined {
	return (error as NodeJS.ErrnoException | null)?.code;
}

async function readUpload(uploadId: string): Promise<ForkUpload> {
	try {
		return forkUploadSchema.parse(
			JSON.parse(await readFile(infoPath(uploadId), "utf8")),
		);
	} catch {
		throw new TRPCError({ code: "NOT_FOUND", message: "Upload not found" });
	}
}

async function removeStaleUploads(now: number): Promise<void> {
	for (const name of await readdir(forkUploadsRoot())) {
		const path = join(forkUploadsRoot(), name);
		const info = await stat(path).catch(() => null);
		if (info && now - info.mtimeMs > STALE_UPLOAD_MS)
			await rm(path, { force: true });
	}
}

export async function forkBeginUpload(
	upload: ForkUpload,
	now = Date.now(),
): Promise<{ uploadId: string; chunkBytes: number }> {
	await mkdir(forkUploadsRoot(), { recursive: true, mode: 0o700 });
	await removeStaleUploads(now);
	const uploadId = randomUUID();
	await writeFile(partPath(uploadId), "", { flag: "wx", mode: 0o600 });
	await writeFile(infoPath(uploadId), JSON.stringify(upload), { mode: 0o600 });
	return { uploadId, chunkBytes: FORK_UPLOAD_CHUNK_BYTES };
}

/** A repeated chunk writes the same bytes again, so a client can resend one whose answer was lost. */
export async function forkAppendUpload(input: {
	uploadId: string;
	offset: number;
	data: string;
}): Promise<{ receivedBytes: number }> {
	const { sizeBytes } = await readUpload(input.uploadId);
	const bytes = Buffer.from(input.data, "base64");
	const end = input.offset + bytes.length;
	if (
		bytes.length === 0 ||
		bytes.length > FORK_UPLOAD_CHUNK_BYTES ||
		end > sizeBytes
	)
		throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid chunk" });
	const file = await open(partPath(input.uploadId), "r+");
	try {
		const { size } = await file.stat();
		if (input.offset > size)
			throw new TRPCError({
				code: "CONFLICT",
				message: `Expected offset ${size}`,
			});
		for (let written = 0; written < bytes.length; ) {
			const { bytesWritten } = await file.write(
				bytes,
				written,
				bytes.length - written,
				input.offset + written,
			);
			written += bytesWritten;
		}
		return { receivedBytes: Math.max(size, end) };
	} finally {
		await file.close();
	}
}

async function readFinishedUpload(uploadId: string): Promise<ForkUpload> {
	const upload = await readUpload(uploadId);
	const { size } = await stat(partPath(uploadId));
	if (size !== upload.sizeBytes)
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: `Upload has ${size} of ${upload.sizeBytes} bytes`,
		});
	return upload;
}

export async function forkCancelUpload(uploadId: string): Promise<void> {
	await rm(infoPath(uploadId), { force: true });
	await rm(partPath(uploadId), { force: true });
}

async function moveFile(source: string, destination: string): Promise<void> {
	try {
		await rename(source, destination);
	} catch (error) {
		if (errnoOf(error) !== "EXDEV") throw error;
		await copyFile(source, destination);
		await rm(source, { force: true });
	}
}

async function addToStore(
	upload: ForkUpload,
	place: (target: string) => Promise<void>,
): Promise<AttachmentUploadResult> {
	const now = Date.now();
	const metadata: AttachmentMetadata = {
		attachmentId: randomUUID(),
		mediaType: mimeTypes.extension(upload.mediaType)
			? upload.mediaType
			: FILE_MEDIA_TYPE,
		originalFilename: upload.originalFilename,
		sizeBytes: upload.sizeBytes,
		createdAt: now,
		lastUsedAt: now,
	};
	const target = prepareAttachmentTarget(metadata);
	try {
		await place(target);
	} catch (error) {
		forkDeleteAttachment(metadata.attachmentId);
		throw error;
	}
	writeAttachmentMetadata(metadata);
	return {
		attachmentId: metadata.attachmentId,
		originalFilename: metadata.originalFilename,
		mediaType: metadata.mediaType,
		sizeBytes: metadata.sizeBytes,
	};
}

export async function forkFinishUpload(
	uploadId: string,
): Promise<AttachmentUploadResult> {
	const upload = await readFinishedUpload(uploadId);
	const result = await addToStore(upload, (target) =>
		moveFile(partPath(uploadId), target),
	);
	await forkCancelUpload(uploadId);
	return result;
}

/** For prompts that take text, such as a terminal's: the file goes in the worktree and the agent gets its path. */
export async function forkFinishUploadInWorktree(
	uploadId: string,
	worktreePath: string,
): Promise<{ path: string }> {
	const upload = await readFinishedUpload(uploadId);
	const directory = ensureWorkspaceAttachmentsDir(worktreePath);
	const fileName = claimFileName({
		attachment: {
			fileId: uploadId,
			name: upload.originalFilename ?? "",
			contentType: upload.mediaType,
			sizeBytes: upload.sizeBytes,
			url: "",
		},
		index: 0,
		used: new Set(),
		directory,
	});
	const destination = join(directory, fileName);
	try {
		await moveFile(partPath(uploadId), destination);
	} catch (error) {
		await rm(destination, { force: true });
		throw error;
	}
	await forkCancelUpload(uploadId);
	return { path: `${WORKSPACE_ATTACHMENTS_DIR}/${fileName}` };
}

const UNAVAILABLE = new Set(["ENOENT", "ENOTDIR", "EACCES", "EPERM"]);

/**
 * Copies a file this host can read itself, so it has no size limit. Null when
 * the host cannot read it or sees a different file: the client sends the bytes.
 */
export async function forkImportLocalFile(input: {
	sourcePath: string;
	mediaType: string;
	originalFilename?: string;
	sizeBytes: number;
}): Promise<AttachmentUploadResult | null> {
	const { sourcePath, ...upload } = input;
	if (!isAbsolute(sourcePath) || /^[\\/]{2}/.test(sourcePath)) return null;
	try {
		const source = await stat(sourcePath);
		if (!source.isFile() || source.size !== upload.sizeBytes) return null;
		return await addToStore(upload, (target) =>
			copyFile(sourcePath, target, constants.COPYFILE_FICLONE),
		);
	} catch (error) {
		if (UNAVAILABLE.has(errnoOf(error) ?? "")) return null;
		throw error;
	}
}

/** An image this large goes to the agent as a path, like any other file. */
export function forkMediaTypeForAgent(
	mediaType: string,
	sizeBytes: number,
): string {
	return mediaType.startsWith("image/") &&
		sizeBytes > MAX_INLINE_ATTACHMENT_BYTES
		? FILE_MEDIA_TYPE
		: mediaType;
}
