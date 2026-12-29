import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { remapDatabase } from "./fork-remap";
import { BackupDatabase as Database } from "./fork-sqlite";

test("rows that two linked profile folders turn into one are kept", async () => {
	const base = await mkdtemp(join(tmpdir(), "paradev-remap-conflict-"));
	try {
		const path = join(base, "host.db");
		const db = new Database(path);
		db.exec(`
			CREATE TABLE nodes (id TEXT PRIMARY KEY, session TEXT, store_root TEXT, cwd TEXT);
			CREATE UNIQUE INDEX nodes_native ON nodes (session, store_root);
			INSERT INTO nodes VALUES ('a', 's', '/old/.claude/projects', '/old/code');
			INSERT INTO nodes VALUES ('b', 's', '/old/.claude-work/projects', '/old/code');
		`);
		db.close();
		remapDatabase(
			path,
			(value) =>
				value
					.replace("/old/.claude-work/projects", "/new/.claude/projects")
					.replace("/old", "/new"),
			"machine",
			"machine",
			new Set(),
		);
		const copy = new Database(path, { readonly: true });
		expect(
			copy.prepare("SELECT id, store_root, cwd FROM nodes ORDER BY id").all(),
		).toEqual([
			{ id: "a", store_root: "/new/.claude/projects", cwd: "/new/code" },
			{ id: "b", store_root: "/old/.claude-work/projects", cwd: "/new/code" },
		]);
		copy.close();
	} finally {
		await rm(base, { recursive: true, force: true });
	}
});
