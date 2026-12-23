import { z } from "zod";
import {
	MAX_ATTACHMENT_RETENTION_DAYS,
	readAttachmentRetentionDays,
	sweepWorkspaceAttachments,
	writeAttachmentRetentionDays,
} from "../../../fork-attachments/fork-attachment-retention";
import {
	forkAppendUpload,
	forkBeginUpload,
	forkCancelUpload,
	forkFinishUpload,
	forkFinishUploadInWorktree,
	forkImportLocalFile,
	forkUploadSchema,
} from "../../../fork-attachments/fork-attachment-upload";
import { protectedProcedure, router } from "../../index";
import { resolveWorktreePath } from "../git/utils/resolve-worktree";

const uploadIdSchema = z.object({ uploadId: z.uuid() });

export const forkAttachmentsRouter = router({
	retention: protectedProcedure.query(() => ({
		days: readAttachmentRetentionDays(),
	})),
	setRetention: protectedProcedure
		.input(
			z.object({
				days: z.number().int().min(0).max(MAX_ATTACHMENT_RETENTION_DAYS),
			}),
		)
		.mutation(({ ctx, input }) => {
			writeAttachmentRetentionDays(input.days);
			return {
				days: input.days,
				...sweepWorkspaceAttachments(ctx.db, input.days),
			};
		}),
	beginUpload: protectedProcedure
		.input(forkUploadSchema)
		.mutation(({ input }) => forkBeginUpload(input)),
	appendUpload: protectedProcedure
		.input(
			uploadIdSchema.extend({
				offset: z.number().int().min(0),
				data: z.string().min(1),
			}),
		)
		.mutation(({ input }) => forkAppendUpload(input)),
	finishUpload: protectedProcedure
		.input(uploadIdSchema)
		.mutation(({ input }) => forkFinishUpload(input.uploadId)),
	finishUploadInWorkspace: protectedProcedure
		.input(uploadIdSchema.extend({ workspaceId: z.string() }))
		.mutation(({ ctx, input }) =>
			forkFinishUploadInWorktree(
				input.uploadId,
				resolveWorktreePath(ctx, input.workspaceId),
			),
		),
	cancelUpload: protectedProcedure
		.input(uploadIdSchema)
		.mutation(({ input }) => forkCancelUpload(input.uploadId)),
	importLocalFile: protectedProcedure
		.input(
			forkUploadSchema.extend({
				sourcePath: z.string().min(1),
				sizeBytes: z.number().int().positive(),
			}),
		)
		.mutation(({ input }) => forkImportLocalFile(input)),
});
