import { existsSync, readdirSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import {
	getAttachmentDir,
	readAttachmentMetadata,
	unindexAttachmentFileId,
} from "../trpc/router/attachments/storage";

export function forkDeleteAttachment(
	attachmentId: string,
	baseDirOverride?: string,
): void {
	const metadata = readAttachmentMetadata(attachmentId, baseDirOverride);
	if (metadata) unindexAttachmentFileId(metadata, baseDirOverride);
	const dir = getAttachmentDir(attachmentId, baseDirOverride);
	if (!existsSync(dir)) return;
	for (const name of readdirSync(dir)) unlinkSync(join(dir, name));
	rmdirSync(dir);
}
