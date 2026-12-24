import { expect, test } from "bun:test";
import {
	mkdir,
	mkdtemp,
	readdir,
	readlink,
	realpath,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeArchive } from "./fork-archive";
import { inventory, suggestedTargets } from "./fork-inventory";
import { normalizeTargets, validateTargets } from "./fork-paths";
import { restoreArchive } from "./fork-restore";
import type { BackupEnvironment } from "./fork-types";

test("typed restore folders are accepted and failures name the folder", async () => {
	const home = await realpath(
		await mkdtemp(join(tmpdir(), "paradev-targets-")),
	);
	try {
		await mkdir(join(home, "Code"));
		await symlink(join(home, "Code"), join(home, "link"));
		const mappings = await normalizeTargets(
			[
				{ id: "a", target: " ~/Developer/app/ " },
				{ id: "b", target: "$HOME/link/api" },
			],
			home,
		);
		expect(mappings.map((mapping) => mapping.target)).toEqual([
			join(home, "Developer", "app"),
			join(home, "Code", "api"),
		]);
		await validateTargets(mappings, home, []);
		await expect(
			validateTargets([{ id: "c", target: "Developer/app" }], home, []),
		).rejects.toThrow("backup_target_invalid: Developer/app");
	} finally {
		await rm(home, { recursive: true, force: true });
	}
});

test("files of installed apps in a backup stay where the new Mac has them", async () => {
	const base = await realpath(
		await mkdtemp(join(tmpdir(), "paradev-installed-")),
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
		const installed = "/Applications/Example.app/Contents/MacOS/tool";
		await mkdir(join(source.home, ".codex", "bin"), { recursive: true });
		await mkdir(source.appHome, { recursive: true });
		await mkdir(source.userData, { recursive: true });
		await symlink(installed, join(source.home, ".codex", "bin", "tool"));
		const manifest = await inventory(source);
		expect(manifest.roots.some((root) => root.path === installed)).toBe(false);

		const copy = join(base, "tool");
		await writeFile(copy, "binary");
		manifest.missing = [];
		manifest.roots.push({
			id: "r999",
			path: installed,
			aliases: [installed],
			kind: "linked",
			bytes: 6,
			files: 1,
		});
		const archive = join(base, "old.paradev-backup");
		await writeArchive(
			archive,
			"installed password",
			manifest,
			undefined,
			undefined,
			undefined,
			undefined,
			new Map([["r999", copy]]),
		);
		const target = environment("target");
		const mappings = suggestedTargets(
			manifest,
			target,
			join(target.home, "code"),
		);
		expect(mappings.find((mapping) => mapping.id === "r999")?.target).toBe(
			installed,
		);
		const journalPath = join(base, "journal.json");
		await restoreArchive({
			archive,
			password: "installed password",
			mappings,
			env: target,
			journalPath,
			keychain: false,
		});
		expect(await readlink(join(target.home, ".codex", "bin", "tool"))).toBe(
			installed,
		);
		expect((await readdir(base)).some((name) => name.includes("discard"))).toBe(
			false,
		);
	} finally {
		await rm(base, { recursive: true, force: true });
	}
});
