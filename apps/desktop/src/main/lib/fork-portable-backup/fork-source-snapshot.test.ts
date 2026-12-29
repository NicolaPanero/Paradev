import { expect, test } from "bun:test";
import {
	appendFile,
	mkdir,
	mkdtemp,
	readFile,
	realpath,
	rm,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeArchive } from "./fork-archive";
import { inventory, suggestedTargets } from "./fork-inventory";
import { restoreArchive } from "./fork-restore";
import { withSourceSnapshot } from "./fork-source-snapshot";
import { BackupDatabase as Database } from "./fork-sqlite";
import type { BackupEnvironment } from "./fork-types";

test("agents that keep writing during a backup do not fail it", async () => {
	const base = await realpath(
		await mkdtemp(join(tmpdir(), "paradev-live-backup-")),
	);
	try {
		const environment = (name: string): BackupEnvironment => ({
			home: join(base, name),
			appHome: join(base, name, ".paradev"),
			userData: join(base, name, "profile"),
			appVersion: "2.0.12",
			machineId: "machine",
			hostId: "host",
		});
		const source = environment("source");
		const agent = join(source.home, ".codex");
		const session = join(agent, "sessions", "chat.jsonl");
		await mkdir(join(agent, "sessions"), { recursive: true });
		await mkdir(source.appHome, { recursive: true });
		await mkdir(source.userData, { recursive: true });
		await writeFile(session, '{"turn":1}\n');
		await writeFile(join(agent, "tmp.lock"), "");
		const state = new Database(join(agent, "state.sqlite"));
		state.exec(
			"PRAGMA journal_mode = WAL; CREATE TABLE turns (n INTEGER); INSERT INTO turns VALUES (1);",
		);

		const manifest = await inventory(source);
		const archive = join(base, "live.paradev-backup");
		await withSourceSnapshot(
			manifest,
			undefined,
			() => {},
			undefined,
			async (sources) => {
				await appendFile(session, '{"turn":2}\n');
				await rm(join(agent, "tmp.lock"));
				await writeFile(join(agent, "new.lock"), "");
				state.exec("INSERT INTO turns VALUES (2)");
				await writeArchive(
					archive,
					"live backup password",
					manifest,
					undefined,
					undefined,
					undefined,
					undefined,
					sources,
				);
			},
		);
		state.close();

		const target = environment("target");
		await restoreArchive({
			archive,
			password: "live backup password",
			mappings: suggestedTargets(manifest, target, join(target.home, "code")),
			env: target,
			journalPath: join(base, "journal.json"),
			keychain: false,
		});
		const restored = join(target.home, ".codex");
		expect(
			await readFile(join(restored, "sessions", "chat.jsonl"), "utf8"),
		).toBe('{"turn":1}\n');
		const copy = new Database(join(restored, "state.sqlite"), {
			readonly: true,
		});
		expect(copy.prepare("SELECT n FROM turns").all()).toEqual([{ n: 1 }]);
		copy.close();
	} finally {
		await rm(base, { recursive: true, force: true });
	}
});

test("names a database that could not be copied safely", async () => {
	const base = await realpath(
		await mkdtemp(join(tmpdir(), "paradev-raw-backup-")),
	);
	try {
		const source: BackupEnvironment = {
			home: join(base, "home"),
			appHome: join(base, "home", ".paradev"),
			userData: join(base, "home", "profile"),
			appVersion: "2.0.12",
			machineId: "machine",
			hostId: "host",
		};
		const agent = join(source.home, ".codex");
		await mkdir(agent, { recursive: true });
		await mkdir(source.appHome, { recursive: true });
		await mkdir(source.userData, { recursive: true });
		const broken = join(agent, "broken.sqlite");
		await writeFile(broken, `SQLite format 3\0${"x".repeat(5000)}`);
		const raw: string[] = [];
		await withSourceSnapshot(
			await inventory(source),
			undefined,
			() => {},
			undefined,
			async () => {},
			(path) => raw.push(path),
		);
		expect(raw).toEqual([broken]);
	} finally {
		await rm(base, { recursive: true, force: true });
	}
});
