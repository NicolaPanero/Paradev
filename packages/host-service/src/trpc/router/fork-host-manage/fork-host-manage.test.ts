import { Database } from "bun:sqlite";
import { afterAll, afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import type { HostDb } from "../../../db";
import { projectFolders } from "../../../db/fork-schema";
import { ensureForkTables } from "../../../db/fork-tables";
import * as schema from "../../../db/schema";
import { projects, workspaces } from "../../../db/schema";
import type { HostServiceContext } from "../../../types";
import { createCallerFactory } from "../../index";
import { cleanupGitOps } from "../workspace-cleanup/git-ops";
import { forkHostManageRouter } from "./fork-host-manage";

const MIGRATIONS_FOLDER = resolve(import.meta.dir, "../../../../drizzle");
const PROJECT_ID = "00000000-0000-4000-8000-000000000001";
const OTHER_ID = "00000000-0000-4000-8000-000000000002";
const root = mkdtempSync(join(tmpdir(), "fork-host-manage-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const originalGitOps = { ...cleanupGitOps };
afterEach(() => Object.assign(cleanupGitOps, originalGitOps));

function setup(state = { hasChanges: false, hasUnpushedCommits: false }) {
	const sqlite = new Database(":memory:");
	const db = drizzle(sqlite, { schema }) as unknown as HostDb;
	migrate(db as never, { migrationsFolder: MIGRATIONS_FOLDER });
	ensureForkTables(sqlite);
	const dir = mkdtempSync(join(root, "case-"));
	const repoPath = join(dir, "repo");
	mkdirSync(join(repoPath, ".git"), { recursive: true });
	const worktreeBaseDir = join(dir, "worktrees");
	const worktreePath = join(worktreeBaseDir, "demo", "feature");
	mkdirSync(worktreePath, { recursive: true });
	db.insert(projects)
		.values({ id: PROJECT_ID, repoPath, name: "demo", worktreeBaseDir })
		.run();
	db.insert(workspaces)
		.values({
			id: "feature",
			projectId: PROJECT_ID,
			worktreePath,
			branch: "feature",
			name: "feature",
			type: "worktree",
		})
		.run();
	cleanupGitOps.resolveGitEnv = async () => ({}) as never;
	cleanupGitOps.readWorktreeState = async () => state;
	cleanupGitOps.removeWorktree = async (input) => {
		rmSync(input.worktreePath, { recursive: true, force: true });
		return { stillRegistered: false };
	};
	const ctx = {
		db,
		userId: "alice",
		isAuthenticated: true,
		organizationId: "org",
		api: null,
		eventBus: {
			broadcastProjectChanged: () => {},
			broadcastTagFoldersChanged: () => {},
			broadcastWorkspaceChanged: () => {},
			broadcastWorkspaceDeletionCommitted: () => {},
			rememberHardDeletion: () => {},
		},
	} as unknown as HostServiceContext;
	const api = createCallerFactory(forkHostManageRouter)(ctx);
	return { db, dir, repoPath, worktreePath, worktreeBaseDir, api };
}

test("deletes the project, its worktree and its folder", async () => {
	const { db, repoPath, worktreePath, worktreeBaseDir, api } = setup();
	expect(await api.inspectProject({ projectId: PROJECT_ID })).toMatchObject({
		repoPath,
		folderRefusal: null,
		worktreeCount: 1,
		hasChanges: false,
	});
	const result = await api.destroyProject({
		projectId: PROJECT_ID,
		deleteFolder: true,
	});
	expect(result.folderDeleted).toBe(true);
	expect(existsSync(repoPath)).toBe(false);
	expect(existsSync(worktreePath)).toBe(false);
	expect(existsSync(join(worktreeBaseDir, "demo"))).toBe(false);
	expect(existsSync(worktreeBaseDir)).toBe(true);
	expect(db.select().from(projects).all()).toEqual([]);
	expect(db.select().from(workspaces).all()).toEqual([]);
});

test("keeps everything when there are changes and the delete is not forced", async () => {
	const { db, repoPath, api } = setup({
		hasChanges: true,
		hasUnpushedCommits: false,
	});
	await expect(
		api.destroyProject({ projectId: PROJECT_ID, deleteFolder: true }),
	).rejects.toThrow("not committed or pushed");
	expect(existsSync(repoPath)).toBe(true);
	expect(db.select().from(projects).all()).toHaveLength(1);
});

test("refuses to delete a folder that another project uses", async () => {
	const { db, dir, repoPath, api } = setup();
	db.insert(projects)
		.values({ id: OTHER_ID, repoPath: join(repoPath, "inner"), name: "inner" })
		.run();
	expect(
		(await api.inspectProject({ projectId: PROJECT_ID })).folderRefusal,
	).toBe("shared-with-project");
	await expect(
		api.destroyProject({ projectId: PROJECT_ID, deleteFolder: true }),
	).rejects.toThrow("cannot be deleted");
	expect(existsSync(join(dir, "repo"))).toBe(true);
	const kept = await api.destroyProject({ projectId: PROJECT_ID });
	expect(kept.folderDeleted).toBe(false);
	expect(existsSync(repoPath)).toBe(true);
});

test("protects repositories linked as an extra folder of another project", async () => {
	const { db, dir, repoPath, api } = setup();
	db.insert(projects)
		.values({ id: OTHER_ID, repoPath: join(dir, "other"), name: "other" })
		.run();
	db.insert(projectFolders)
		.values({ id: "linked", projectId: OTHER_ID, path: repoPath, position: 0 })
		.run();
	await expect(
		api.destroyProject({
			projectId: PROJECT_ID,
			deleteFolder: true,
			force: true,
		}),
	).rejects.toThrow("cannot be deleted");
	expect(existsSync(repoPath)).toBe(true);
});
