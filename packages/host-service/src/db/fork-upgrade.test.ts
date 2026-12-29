import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import {
	cpSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runMigrations } from "@superset/shared/sqlite-migrations";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { seedForkArchiveRetention } from "../runtime/archived-workspace-cleanup/fork-archive-default";
import type { HostDb } from "./db";
import { ensureForkTables } from "./fork-tables";
import * as schema from "./schema";

const MIGRATIONS = resolve(import.meta.dir, "../../drizzle");
const LAST_MIGRATION_OF_2_0_16 = 39;

test("a host.db of the 2.0.16 fork upgrades with its rows and fork tables intact", () => {
	const folder = mkdtempSync(join(tmpdir(), "fork-upgrade-"));
	try {
		const old = join(folder, "drizzle");
		cpSync(MIGRATIONS, old, { recursive: true });
		const journalPath = join(old, "meta/_journal.json");
		const journal = JSON.parse(readFileSync(journalPath, "utf8"));
		journal.entries = journal.entries.filter(
			(entry: { idx: number }) => entry.idx <= LAST_MIGRATION_OF_2_0_16,
		);
		writeFileSync(journalPath, JSON.stringify(journal));

		const sqlite = new Database(join(folder, "host.db"));
		const db = drizzle(sqlite, { schema });
		runMigrations(db, old);
		ensureForkTables(sqlite);
		sqlite.exec(`
			INSERT INTO host_settings (id) VALUES (1);
			INSERT INTO projects (id, repo_path, created_at) VALUES ('p', '/repo', 1);
			INSERT INTO workspaces (id, project_id, worktree_path, branch, name, created_at, archived_at, archive_reason) VALUES
				('live', 'p', '/wt/live', 'live', 'live', 1, NULL, NULL),
				('archived', 'p', '/wt/archived', 'archived', 'archived', 1, 5, 'user');
			INSERT INTO project_folders (id, project_id, path, created_at) VALUES ('f', 'p', '/extra', 1);
			INSERT INTO workspace_folder_worktrees VALUES ('archived', 'f', '/wt/extra', 'archived', 1);
		`);
		const tables = () =>
			sqlite
				.query<{ name: string }, []>(
					"SELECT name FROM sqlite_master WHERE type = 'table'",
				)
				.all()
				.map((row) => row.name);
		const before = tables();

		runMigrations(db, MIGRATIONS);
		ensureForkTables(sqlite);
		seedForkArchiveRetention(db as unknown as HostDb);

		expect(tables()).toEqual(expect.arrayContaining(before));
		expect(tables()).toContain("workspace_archive_defaults");
		expect(
			sqlite
				.query(
					"SELECT id, archived_at, teardown_ran_at FROM workspaces ORDER BY id",
				)
				.all(),
		).toEqual([
			{ id: "archived", archived_at: 5, teardown_ran_at: null },
			{ id: "live", archived_at: null, teardown_ran_at: null },
		]);
		expect(
			sqlite
				.query("SELECT worktree_path FROM workspace_folder_worktrees")
				.all(),
		).toEqual([{ worktree_path: "/wt/extra" }]);
		expect(
			sqlite
				.query(
					"SELECT archived_workspace_retention_days AS days FROM host_settings",
				)
				.all(),
		).toEqual([{ days: 36_500 }]);
		expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
		sqlite.close();
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
});
