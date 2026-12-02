import {
	type ChatDb,
	chatJournal,
	chatSessionsLocal,
} from "@superset/chat-runtime";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { deleteAttachment } from "../trpc/router/attachments/storage";

const attachmentIdSchema = z.uuid();

export function forkCleanupSessionAttachments(
	db: ChatDb,
	scopeId: string,
	baseDirOverride?: string,
): string[] {
	const content = sql`CASE WHEN part.type = 'object' THEN part.value ELSE '{}' END`;
	const attachmentId = sql<string>`json_extract(${content}, '$.attachmentId')`;
	const parts = sql`json_each(${chatJournal.eventJson}, '$.item.content') AS part`;
	const isAttachment = sql`json_extract(${content}, '$.type') = 'attachment'
		AND json_type(${content}, '$.attachmentId') = 'text'`;
	const attachments = db.all<{ attachmentId: string }>(sql`
		WITH candidates AS (
			SELECT DISTINCT ${attachmentId} AS attachment_id
			FROM ${chatSessionsLocal}
			JOIN ${chatJournal} ON ${chatJournal.sessionId} = ${chatSessionsLocal.sessionId}
			JOIN ${parts}
			WHERE ${chatSessionsLocal.scopeId} = ${scopeId} AND ${isAttachment}
		)
		SELECT attachment_id AS attachmentId FROM candidates
		WHERE attachment_id NOT IN (
			SELECT ${attachmentId}
			FROM ${chatJournal}
			LEFT JOIN ${chatSessionsLocal} ON ${chatSessionsLocal.sessionId} = ${chatJournal.sessionId}
			JOIN ${parts}
			WHERE ${chatSessionsLocal.scopeId} IS NOT ${scopeId}
				AND ${isAttachment} AND ${attachmentId} IN (SELECT attachment_id FROM candidates)
		)
	`);

	const warnings: string[] = [];
	for (const { attachmentId } of attachments) {
		if (!attachmentIdSchema.safeParse(attachmentId).success) continue;
		try {
			deleteAttachment(attachmentId, baseDirOverride);
		} catch (error) {
			warnings.push(
				`Failed to remove session attachment ${attachmentId}: ${error}`,
			);
		}
	}
	return warnings;
}
