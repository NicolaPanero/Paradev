import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { simpleGit } from "simple-git";
import type { HostDb } from "../db";
import { projectFolders } from "../db/fork-schema";
import { ensureForkTables } from "../db/fork-tables";
import * as schema from "../db/schema";
import { projects, workspaces } from "../db/schema";
import type { HostServiceContext } from "../types";
import { gitAddFolderWorktreeTask } from "../workers/tasks/folder-worktrees";
import { forkSaveWorktreeTask } from "../workers/tasks/fork-save-worktree";
import {
	gitWorktreeRemoveTask,
	gitWorktreeStateTask,
} from "../workers/tasks/git";
import {
	folderWorktreeGit,
	provisionFolderWorktrees,
	removeFolderWorktrees,
} from "./folder-worktrees";
import { dirtyForkFolders } from "./fork-folder-changes";
import { listWorkspaceFolders } from "./project-folders";

const root = realpathSync(mkdtempSync(join(tmpdir(), "fork-folder-changes-")));
const originalGit = { ...folderWorktreeGit };
afterAll(() => {
	Object.assign(folderWorktreeGit, originalGit);
	rmSync(root, { recursive: true, force: true });
});
Object.assign(folderWorktreeGit, {
	add: gitAddFolderWorktreeTask.handler,
	remove: gitWorktreeRemoveTask.handler,
	state: gitWorktreeStateTask.handler,
	save: forkSaveWorktreeTask.handler,
});

test("a forced delete saves the uncommitted work of each folder before it goes", async () => {
	const sqlite = new Database(":memory:");
	const db = drizzle(sqlite, { schema }) as unknown as HostDb;
	migrate(db as never, {
		migrationsFolder: resolve(import.meta.dir, "../../drizzle"),
	});
	ensureForkTables(sqlite);
	const extra = join(root, "extra");
	mkdirSync(extra);
	mkdirSync(join(root, "worktrees"));
	const git = simpleGit(extra);
	await git.init(["-b", "main"]);
	await git.addConfig("user.email", "t@example.com");
	await git.addConfig("user.name", "t");
	writeFileSync(join(extra, "a.txt"), "a");
	await git.add(".");
	await git.commit("init");
	db.insert(projects)
		.values({ id: "p1", repoPath: join(root, "main"), name: "p" })
		.run();
	db.insert(workspaces)
		.values({
			id: "w1",
			projectId: "p1",
			worktreePath: join(root, "worktrees", "feature"),
			branch: "feature",
			name: "w",
			type: "worktree",
		})
		.run();
	db.insert(projectFolders)
		.values({ id: "f1abcdef", projectId: "p1", path: extra })
		.run();
	const ctx = {
		db,
		credentials: { getCredentials: async () => ({ env: {} }) },
	} as unknown as HostServiceContext;
	expect(await provisionFolderWorktrees(ctx, "w1")).toEqual([]);
	const worktree = listWorkspaceFolders(db, "w1")[0]?.path ?? "";

	expect(await dirtyForkFolders(ctx, "w1")).toEqual([]);
	writeFileSync(join(worktree, "a.txt"), "changed");
	writeFileSync(join(worktree, "new.txt"), "work");
	expect(await dirtyForkFolders(ctx, "w1")).toEqual(["extra"]);
	expect(await removeFolderWorktrees(ctx, "w1")).toHaveLength(1);
	expect(existsSync(worktree)).toBe(true);

	const saved: string[] = [];
	expect(
		await removeFolderWorktrees(ctx, "w1", true, (message) =>
			saved.push(message),
		),
	).toEqual([]);
	expect(existsSync(worktree)).toBe(false);
	const ref = saved[0]?.match(/refs\/paradev\/\S+/)?.[0];
	expect(await git.show([`${ref}:new.txt`])).toBe("work");
	expect(await git.show([`${ref}:a.txt`])).toBe("changed");
});
