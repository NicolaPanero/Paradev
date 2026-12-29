import { MAX_INLINE_ATTACHMENT_BYTES } from "@superset/shared/attachment-limits";
import { assertWithinLimits } from "./sendAttachmentsToWorkspace";

/** A host that cannot take a file in pieces keeps the limit of one request. */
export function forkRefuseLarge(file: File): void {
	assertWithinLimits([file], MAX_INLINE_ATTACHMENT_BYTES);
}
