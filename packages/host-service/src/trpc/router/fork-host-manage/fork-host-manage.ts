import { existsSync, mkdirSync, rmdirSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, normalize, relative } from "node:path";
import { resolveAppHomeDir } from "@superset/agent-setup/paths";
import {
	chatJournal,
	chatSessionsLocal,
	chatSyncState,
} from "@superset/chat-runtime";
import { TRPCError } from "@trpc/server";
import { eq, ne } from "drizzle-orm";
import { z } from "zod";
import { projectFolders } from "../../../db/fork-schema";
import { projects, workspaces } from "../../../db/schema";
import { getProjectIncludingDeleted } from "../../../projects/local-project-store";
import {
	purgeDeletedProject,
	softDeleteProject,
} from "../../../projects/project-deletion";
import type { HostServiceContext } from "../../../types";
import { machineOnlyProcedure, protectedProcedure, router } from "../../index";
import { getHostWorktreeBaseDir } from "../settings/worktree-location";
import { cleanupGitOps } from "../workspace-cleanup/git-ops";
import {
	projectWorktreesFolderCandidates,
	projectWorktreesRoot,
} from "../workspace-creation/shared/worktree-paths";
import { projectFolderRefusal } from "./projectFolderSafety";

const projectInput = z.object({ projectId: z.string().uuid() });

function project(ctx: HostServiceContext, projectId: string) {
	const row = getProjectIncludingDeleted(ctx.db, projectId);
	if (!row)
		throw new TRPCError({ code: "NOT_FOUND", message: "Project not found" });
	return row;
}

function worktreesOf(
	ctx: HostServiceContext,
	row: { id: string; repoPath: string },
) {
	return ctx.db
		.select()
		.from(workspaces)
		.where(eq(workspaces.projectId, row.id))
		.all()
		.filter(
			(workspace) =>
				workspace.type !== "local" &&
				workspace.worktreePath !== row.repoPath &&
				existsSync(workspace.worktreePath),
		);
}

function folderRefusal(
	ctx: HostServiceContext,
	row: { id: string; repoPath: string },
) {
	const otherPaths = [
		...ctx.db
			.select({ path: projectFolders.path })
			.from(projectFolders)
			.where(ne(projectFolders.projectId, row.id))
			.all(),
		...ctx.db
			.select({ path: projects.repoPath })
			.from(projects)
			.where(ne(projects.id, row.id))
			.all(),
		...ctx.db
			.select({
				path: workspaces.worktreePath,
				projectId: workspaces.projectId,
			})
			.from(workspaces)
			.all()
			.filter((workspace) => workspace.projectId !== row.id),
	].map(({ path }) => path);
	const refusal = projectFolderRefusal({
		folder: row.repoPath,
		home: homedir(),
		appHome: resolveAppHomeDir(),
		otherPaths,
	});
	if (refusal) return refusal;
	try {
		if (!statSync(row.repoPath).isDirectory()) return "missing";
	} catch {
		return "missing";
	}
	return existsSync(join(row.repoPath, ".git")) ? null : "not-a-repository";
}

async function folderState(ctx: HostServiceContext, path: string) {
	try {
		const gitEnv = await cleanupGitOps.resolveGitEnv(ctx, path);
		return await cleanupGitOps.readWorktreeState({
			worktreePath: path,
			gitEnv,
		});
	} catch {
		return { hasChanges: false, hasUnpushedCommits: false };
	}
}

async function inspect(ctx: HostServiceContext, projectId: string) {
	const row = project(ctx, projectId);
	const worktrees = worktreesOf(ctx, row);
	const states = await Promise.all(
		[row.repoPath, ...worktrees.map((w) => w.worktreePath)]
			.filter((path) => existsSync(path))
			.map((path) => folderState(ctx, path)),
	);
	return {
		repoPath: row.repoPath,
		folderRefusal: folderRefusal(ctx, row),
		worktreeCount: worktrees.length,
		hasChanges: states.some((state) => state.hasChanges),
		hasUnpushedCommits: states.some((state) => state.hasUnpushedCommits),
	};
}

export const forkHostManageRouter = router({
	inspectProject: protectedProcedure
		.input(projectInput)
		.query(({ ctx, input }) => inspect(ctx, input.projectId)),

	destroyProject: machineOnlyProcedure
		.input(
			projectInput.extend({
				deleteFolder: z.boolean().default(false),
				force: z.boolean().default(false),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			const row = project(ctx, input.projectId);
			const state = await inspect(ctx, input.projectId);
			if (
				input.deleteFolder &&
				state.folderRefusal &&
				state.folderRefusal !== "missing"
			)
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: `The folder ${row.repoPath} cannot be deleted (${state.folderRefusal})`,
				});
			if (!input.force && (state.hasChanges || state.hasUnpushedCommits))
				throw new TRPCError({
					code: "CONFLICT",
					message: "The project has changes that are not committed or pushed",
				});
			const worktrees = worktreesOf(ctx, row);
			await softDeleteProject(ctx, row.id);
			if (worktrees.length > 0) {
				const gitEnv = await cleanupGitOps
					.resolveGitEnv(ctx, row.repoPath)
					.catch(() => null);
				for (const worktree of worktrees) {
					const removed = gitEnv
						? await cleanupGitOps
								.removeWorktree({
									repoPath: row.repoPath,
									worktreePath: worktree.worktreePath,
									gitEnv,
									force: input.force,
								})
								.catch(() => ({ stillRegistered: true }))
						: { stillRegistered: true };
					if (removed.stillRegistered && input.force && input.deleteFolder)
						rmSync(worktree.worktreePath, { recursive: true, force: true });
				}
			}
			await purgeDeletedProject(ctx, row.id);
			const base = row.worktreeBaseDir ?? getHostWorktreeBaseDir(ctx);
			for (const folder of projectWorktreesFolderCandidates(row)) {
				try {
					rmdirSync(projectWorktreesRoot(folder, base));
				} catch {}
			}
			if (input.deleteFolder && state.folderRefusal === null)
				rmSync(row.repoPath, { recursive: true, force: true });
			return {
				repoPath: row.repoPath,
				folderDeleted: input.deleteFolder && state.folderRefusal === null,
			};
		}),

	ensureFolder: protectedProcedure
		.input(z.object({ path: z.string().min(1) }))
		.mutation(({ input }) => {
			const path = normalize(input.path);
			const inside = relative(homedir(), path);
			if (
				!isAbsolute(path) ||
				!inside ||
				inside.startsWith("..") ||
				isAbsolute(inside)
			)
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Choose a folder inside the home folder of the host",
				});
			mkdirSync(path, { recursive: true });
			return { path };
		}),

	deleteChat: protectedProcedure
		.input(z.object({ sessionId: z.string().min(1) }))
		.mutation(async ({ ctx, input }) => {
			const chat = ctx.runtime.chat?.();
			if (!chat)
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: "Chat is not available on this host",
				});
			await chat.commands
				.closeSession({ sessionId: input.sessionId, userClosed: true })
				.catch(() => {});
			const db = chat.db;
			db.transaction(() => {
				db.delete(chatJournal)
					.where(eq(chatJournal.sessionId, input.sessionId))
					.run();
				db.delete(chatSessionsLocal)
					.where(eq(chatSessionsLocal.sessionId, input.sessionId))
					.run();
				db.delete(chatSyncState)
					.where(eq(chatSyncState.sessionId, input.sessionId))
					.run();
			});
			return { success: true };
		}),
});
