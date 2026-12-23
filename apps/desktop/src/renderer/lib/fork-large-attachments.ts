import { MAX_INLINE_ATTACHMENT_BYTES } from "@superset/shared/attachment-limits";
import { isMissingProcedureError } from "@superset/shared/missing-procedure-error";
import { fileToBase64 } from "./file-to-base64";
import {
	type HostServiceClient,
	hostServiceQueryRetry,
	hostServiceQueryRetryDelay,
} from "./host-service-client";

export type ForkUploadClient = Pick<HostServiceClient, "forkAttachments">;

export interface ForkLargeAttachments {
	toStore(
		file: File,
		name: string,
		signal?: AbortSignal,
	): Promise<{
		type: "attachment";
		attachmentId: string;
		name: string;
		mimeType: string;
		sizeBytes: number;
	}>;
	toWorkspace(workspaceId: string, file: File, name: string): Promise<string>;
}

export function forkIsLargeAttachment(file: File): boolean {
	return file.size > MAX_INLINE_ATTACHMENT_BYTES;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function sendChunk(
	send: () => Promise<unknown>,
	signal: AbortSignal | undefined,
	delay: (attempt: number) => number,
): Promise<void> {
	for (let attempt = 0; ; attempt++) {
		try {
			await send();
			return;
		} catch (error) {
			if (signal?.aborted || !hostServiceQueryRetry(attempt, error))
				throw error;
			await pause(delay(attempt));
		}
	}
}

/**
 * Sends a file in pieces, so no request holds all of it. `onUnsupported` runs
 * for a host that is too old to take pieces.
 */
async function sendInPieces(options: {
	client: ForkUploadClient;
	file: File;
	name: string;
	signal?: AbortSignal;
	onUnsupported: (file: File) => void;
	retryDelay: (attempt: number) => number;
}): Promise<string> {
	const { file, name, signal } = options;
	const api = options.client.forkAttachments;
	const { uploadId, chunkBytes } = await api.beginUpload
		.mutate(
			{ mediaType: file.type, originalFilename: name, sizeBytes: file.size },
			{ signal },
		)
		.catch((error: unknown) => {
			if (isMissingProcedureError(error)) options.onUnsupported(file);
			throw error;
		});
	try {
		for (let offset = 0; offset < file.size; offset += chunkBytes) {
			const data = await fileToBase64(file.slice(offset, offset + chunkBytes));
			await sendChunk(
				() => api.appendUpload.mutate({ uploadId, offset, data }, { signal }),
				signal,
				options.retryDelay,
			);
		}
	} catch (error) {
		void api.cancelUpload.mutate({ uploadId }).catch(() => {});
		throw error;
	}
	return uploadId;
}

export function forkLargeAttachments(
	client: ForkUploadClient,
	onUnsupported: (file: File) => void,
	retryDelay = hostServiceQueryRetryDelay,
): ForkLargeAttachments {
	const send = (file: File, name: string, signal?: AbortSignal) =>
		sendInPieces({ client, file, name, signal, onUnsupported, retryDelay });
	return {
		async toStore(file, name, signal) {
			const uploadId = await send(file, name, signal);
			const stored = await client.forkAttachments.finishUpload.mutate(
				{ uploadId },
				{ signal },
			);
			return {
				type: "attachment",
				attachmentId: stored.attachmentId,
				name,
				mimeType: stored.mediaType,
				sizeBytes: stored.sizeBytes,
			};
		},
		async toWorkspace(workspaceId, file, name) {
			const uploadId = await send(file, name);
			const { path } =
				await client.forkAttachments.finishUploadInWorkspace.mutate({
					uploadId,
					workspaceId,
				});
			return path;
		},
	};
}
