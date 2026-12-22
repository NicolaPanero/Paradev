import { basename } from "node:path";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { projectFolders, workspaceFolderWorktrees } from "../db/fork-schema";
import { createGitEnvResolver } from "../runtime/git/git";
import { isMissingPath } from "../runtime/path-state";
import { isIndeterminateGitTaskFailure } from "../trpc/router/workspace-cleanup/git-ops";
import type { HostServiceContext } from "../types";
import { folderWorktreeGit } from "./folder-worktrees";

type Context = Pick<HostServiceContext, "db" | "credentials">;

/** Names the extra folders of a workspace whose worktree has uncommitted work. */
export async function dirtyForkFolders(
	ctx: Context,
	workspaceId: string,
	signal?: AbortSignal,
): Promise<string[]> {
	const rows = ctx.db
		.select({
			worktreePath: workspaceFolderWorktrees.worktreePath,
			folderPath: projectFolders.path,
		})
		.from(workspaceFolderWorktrees)
		.innerJoin(
			projectFolders,
			eq(projectFolders.id, workspaceFolderWorktrees.folderId),
		)
		.where(eq(workspaceFolderWorktrees.workspaceId, workspaceId))
		.all()
		.filter((row) => !isMissingPath(row.worktreePath));
	const dirty = await Promise.all(
		rows.map(async ({ worktreePath, folderPath }) => {
			const name = basename(folderPath);
			try {
				const gitEnv = await createGitEnvResolver(ctx.credentials)(folderPath);
				const state = await folderWorktreeGit.state(
					{ worktreePath, gitEnv },
					signal,
				);
				return state.hasChanges ? name : null;
			} catch (error) {
				// Git itself refuses to remove a dirty worktree later, so only an unknown state stops here.
				if (!isIndeterminateGitTaskFailure(error)) return null;
				throw new TRPCError({
					code: "INTERNAL_SERVER_ERROR",
					message: `Couldn't verify the worktree of ${name} at ${worktreePath}`,
				});
			}
		}),
	);
	return dirty.filter((name) => name !== null);
}

export async function forkFolderChanges(
	ctx: Context,
	workspaceId: string,
	hasChanges: boolean,
	signal?: AbortSignal,
): Promise<{ hasChanges: boolean; forkDirtyFolders: string[] }> {
	const forkDirtyFolders = await dirtyForkFolders(ctx, workspaceId, signal);
	return {
		hasChanges: hasChanges || forkDirtyFolders.length > 0,
		forkDirtyFolders,
	};
}

export async function assertForkFoldersClean(
	ctx: Context,
	workspaceId: string,
	signal: AbortSignal,
): Promise<void> {
	const dirty = await dirtyForkFolders(ctx, workspaceId, signal);
	if (dirty.length)
		throw new TRPCError({
			code: "CONFLICT",
			message: `Uncommitted changes in: ${dirty.join(", ")}`,
		});
}
