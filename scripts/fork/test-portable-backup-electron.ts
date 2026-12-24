import assert from "node:assert/strict";
import {
	lstat,
	mkdir,
	mkdtemp,
	readFile,
	realpath,
	rm,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	inspectArchive,
	writeArchive,
} from "../../apps/desktop/src/main/lib/fork-portable-backup/fork-archive";
import {
	inventory,
	suggestedTargets,
} from "../../apps/desktop/src/main/lib/fork-portable-backup/fork-inventory";
import { backupFs } from "../../apps/desktop/src/main/lib/fork-portable-backup/fork-native-fs";
import { restoreArchive } from "../../apps/desktop/src/main/lib/fork-portable-backup/fork-restore";
import type { BackupEnvironment } from "../../apps/desktop/src/main/lib/fork-portable-backup/fork-types";

function makeAsar(payload: Buffer) {
	const files = {
		files: { "settings.json": { size: payload.length, offset: "0" } },
	};
	const metadata = Buffer.from(JSON.stringify(files));
	const paddedSize = Math.ceil(metadata.length / 4) * 4;
	const header = Buffer.alloc(16 + paddedSize);
	// Chromium Pickle stores the header length, then the JSON string.
	header.writeUInt32LE(4, 0);
	header.writeUInt32LE(8 + paddedSize, 4);
	header.writeUInt32LE(4 + paddedSize, 8);
	header.writeUInt32LE(metadata.length, 12);
	metadata.copy(header, 16);
	return Buffer.concat([header, payload]);
}

async function roundTrip(base: string) {
	const source: BackupEnvironment = {
		home: join(base, "source"),
		appHome: join(base, "source", ".superset"),
		userData: join(base, "source", "DesktopProfile"),
		appVersion: "2.0.9",
		machineId: "old-machine",
		hostId: "old-host",
	};
	const relativeAsar = join(
		"previous-app",
		"Superset++.app",
		"Contents",
		"Resources",
		"app.asar",
	);
	const asar = join(source.appHome, relativeAsar);
	const payload = Buffer.from(JSON.stringify({ path: source.appHome }));
	const original = makeAsar(payload);
	await mkdir(dirname(asar), { recursive: true });
	await mkdir(source.userData, { recursive: true });
	await writeFile(asar, original);
	assert((await lstat(asar)).isDirectory());
	assert.deepEqual(await readFile(join(asar, "settings.json")), payload);

	const manifest = await inventory(source);
	const archive = join(base, "complete.paradev-backup");
	const password = "portable-test-password";
	await writeArchive(archive, password, manifest);
	assert.equal(
		manifest.roots.find((root) => root.kind === "app")?.bytes,
		original.length,
	);
	assert.deepEqual(
		(await inspectArchive(archive, password)).manifest,
		manifest,
	);

	const target: BackupEnvironment = {
		...source,
		home: join(base, "target"),
		appHome: join(base, "target", ".paradev"),
		userData: join(base, "target", "DesktopProfile"),
		machineId: "new-machine",
		hostId: "new-host",
	};
	const journalPath = join(base, "restore.json");
	await restoreArchive({
		archive,
		password,
		mappings: suggestedTargets(manifest, target, join(target.home, "Projects")),
		env: target,
		journalPath,
		keychain: false,
	});
	const restored = join(target.appHome, relativeAsar);
	assert.deepEqual(await backupFs.promises.readFile(restored), original);
	assert.deepEqual(await readFile(join(restored, "settings.json")), payload);
}

if (process.versions.electron) {
	await roundTrip(resolve(process.argv[2]));
	console.log("Electron portable backup round trip passed");
} else {
	const electron = process.argv[2];
	if (!electron) throw new Error("Supply the path to the Electron executable");
	const staging = await mkdtemp(
		join(await realpath(tmpdir()), "fork-electron-backup-"),
	);
	try {
		const { outputs } = await Bun.build({
			entrypoints: [fileURLToPath(import.meta.url)],
			target: "node",
			format: "esm",
			outdir: staging,
			naming: "[name].mjs",
		});
		const child = Bun.spawn([resolve(electron), outputs[0].path, staging], {
			env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
			stdout: "inherit",
			stderr: "inherit",
		});
		process.exitCode = await child.exited;
	} finally {
		await rm(staging, { recursive: true, force: true });
	}
}
