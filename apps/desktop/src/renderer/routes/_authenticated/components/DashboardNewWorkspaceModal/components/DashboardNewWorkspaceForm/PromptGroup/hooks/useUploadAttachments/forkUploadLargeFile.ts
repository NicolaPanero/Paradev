import { MAX_ATTACHMENT_BYTES } from "@superset/shared/attachment-limits";
import { isMissingProcedureError } from "@superset/shared/missing-procedure-error";
import {
	forkIsLargeAttachment,
	forkLargeAttachments,
} from "renderer/lib/fork-large-attachments";
import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";
import { assertWithinLimits } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/utils/sendAttachmentsToWorkspace";
import { forkRefuseLarge } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/usePaneRegistry/utils/sendAttachmentsToWorkspace/forkRefuseLarge";

type Ready = { kind: "ready"; attachmentId: string };

export function forkIsThisComputer(hostUrl: string): boolean {
	return /^http:\/\/(127\.0\.0\.1|localhost):/.test(hostUrl);
}

/**
 * Null when the file fits in one request or goes to the cloud. The host on
 * this computer copies the file from the disk, so there it has no size limit.
 */
export async function forkUploadLargeFile(
	hostUrl: string,
	file: File,
	host = getHostServiceClientByUrl,
	pathOf = (from: File) => window.webUtils.getPathForFile(from),
): Promise<Ready | null> {
	if (!forkIsLargeAttachment(file) || !/^https?:/.test(hostUrl)) return null;
	const client = host(hostUrl);
	const sourcePath = forkIsThisComputer(hostUrl) ? pathOf(file) : "";
	if (sourcePath) {
		const copied = await client.forkAttachments.importLocalFile
			.mutate({
				sourcePath,
				mediaType: file.type,
				originalFilename: file.name || undefined,
				sizeBytes: file.size,
			})
			.catch((error: unknown) => {
				if (isMissingProcedureError(error)) return null;
				throw error;
			});
		if (copied) return { kind: "ready", attachmentId: copied.attachmentId };
	}
	assertWithinLimits([file], MAX_ATTACHMENT_BYTES);
	const { attachmentId } = await forkLargeAttachments(
		client,
		forkRefuseLarge,
	).toStore(file, file.name);
	return { kind: "ready", attachmentId };
}
