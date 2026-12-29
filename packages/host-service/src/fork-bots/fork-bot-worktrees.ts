import { eq } from "drizzle-orm";
import type { HostDb } from "../db";
import { forkBotWorktrees } from "../db/fork-schema";

export function forkMarkBotWorktree(db: HostDb, workspaceId: string): void {
	db.insert(forkBotWorktrees)
		.values({ workspaceId })
		.onConflictDoNothing()
		.run();
}

/** A protected agent can change the files that the scripts of this workspace run. */
export function forkIsBotWorktree(db: HostDb, workspaceId: string): boolean {
	return !!db
		.select()
		.from(forkBotWorktrees)
		.where(eq(forkBotWorktrees.workspaceId, workspaceId))
		.get();
}
