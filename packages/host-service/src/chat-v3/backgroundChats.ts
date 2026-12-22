import { desc, eq } from "drizzle-orm";
import type { HostDb } from "../db";
import { backgroundChats } from "../db/fork-schema";

export type BackgroundChat = typeof backgroundChats.$inferSelect;

export const BACKGROUND_CHAT_LIMIT = 20;

/**
 * Records a closed chat pane. Returns the oldest idle chats past the limit:
 * the caller closes each one, then forgets it with `unparkChat`.
 */
export function parkChat(
	db: HostDb,
	chat: Omit<BackgroundChat, "parkedAt">,
	now = Date.now(),
	limit = BACKGROUND_CHAT_LIMIT,
	isWorking: (chat: BackgroundChat) => boolean = () => false,
): BackgroundChat[] {
	db.insert(backgroundChats)
		.values({ ...chat, parkedAt: now })
		.onConflictDoUpdate({
			target: backgroundChats.terminalId,
			set: {
				workspaceId: chat.workspaceId,
				title: chat.title,
				paneData: chat.paneData,
				parkedAt: now,
			},
		})
		.run();
	const parked = listParkedChats(db, chat.workspaceId);
	const excess = parked.length - limit;
	if (excess <= 0) return [];
	return parked
		.filter((row) => row.terminalId !== chat.terminalId && !isWorking(row))
		.slice(-excess)
		.reverse();
}

export function listParkedChats(
	db: HostDb,
	workspaceId: string,
): BackgroundChat[] {
	return db
		.select()
		.from(backgroundChats)
		.where(eq(backgroundChats.workspaceId, workspaceId))
		.orderBy(desc(backgroundChats.parkedAt))
		.all();
}

export function unparkChat(db: HostDb, terminalId: string): void {
	db.delete(backgroundChats)
		.where(eq(backgroundChats.terminalId, terminalId))
		.run();
}
