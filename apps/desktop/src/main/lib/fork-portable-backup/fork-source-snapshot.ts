import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BackupFiles } from "./fork-backup-files";
import { walk } from "./fork-inventory";
import { backupFs } from "./fork-native-fs";
import { copyDatabase } from "./fork-selection-db";
import type { BackupManifest, BackupRoot, Progress } from "./fork-types";

const { chmod, mkdtemp, open, rename, rm, stat, utimes } = backupFs.promises;
const sqliteHeader = Buffer.from("SQLite format 3\0");
const skippedByCopy = /No such file or directory|\(not copied\)|is a socket/;

function run(command: string, args: string[], signal?: AbortSignal) {
	return new Promise<string[]>((resolve, reject) => {
		const child = spawn(command, args, {
			stdio: ["ignore", "ignore", "pipe"],
			signal,
		});
		let errors = "";
		child.stderr.on("data", (chunk) => {
			errors += String(chunk);
		});
		child.on("error", reject);
		child.on("close", (code) => {
			const lines = errors.split("\n").filter(Boolean);
			resolve(code === 0 ? [] : lines.length ? lines : [`exit ${code}`]);
		});
	});
}

// Copy-on-write clones are instant and take no space on APFS or Btrfs.
async function cloneTree(source: string, target: string, signal?: AbortSignal) {
	const args =
		process.platform === "darwin"
			? ["-c", "-R", "-P", "-p", source, target]
			: ["-R", "-P", "-p", "--reflink=auto", source, target];
	const errors = await run("/bin/cp", args, signal);
	const fatal = errors.filter((line) => !skippedByCopy.test(line));
	if (fatal.length)
		throw new Error(`backup_snapshot_failed: ${fatal[0]?.slice(-200)}`);
	await stat(target);
}

async function isDatabase(path: string) {
	const file = await open(path, "r");
	try {
		const header = Buffer.alloc(sqliteHeader.length);
		const { bytesRead } = await file.read(header, 0, header.length, 0);
		return bytesRead === header.length && header.equals(sqliteHeader);
	} finally {
		await file.close();
	}
}

async function settleDatabases(
	root: BackupRoot,
	copy: string,
	selection: BackupFiles | undefined,
	scratch: string,
	onRawDatabase: (path: string) => void,
) {
	const databases: {
		original: string;
		copy: string;
		mode: number;
		mtime: Date;
	}[] = [];
	for await (const entry of walk(
		root.path,
		root.kind,
		"",
		selection,
		false,
		copy,
	))
		if (
			entry.stat.isFile() &&
			entry.stat.size >= sqliteHeader.length &&
			entry.source === join(copy, entry.rel) &&
			(await isDatabase(entry.source))
		)
			databases.push({
				original: entry.path,
				copy: entry.source,
				mode: entry.stat.mode & 0o777,
				mtime: entry.stat.mtime,
			});
	for (const [index, database] of databases.entries()) {
		const settled = join(scratch, `database-${index}.db`);
		try {
			copyDatabase(database.original, settled);
		} catch {
			await rm(settled, { force: true });
			onRawDatabase(database.original);
			continue;
		}
		await rename(settled, database.copy);
		await chmod(database.copy, database.mode);
		await utimes(database.copy, database.mtime, database.mtime);
		for (const suffix of ["-wal", "-shm", "-journal"])
			await rm(database.copy + suffix, { force: true });
	}
}

/** `onRawDatabase` names each database that is in the backup only as a plain file copy. */
export async function withSourceSnapshot<T>(
	manifest: BackupManifest,
	selection: BackupFiles | undefined,
	progress: Progress,
	signal: AbortSignal | undefined,
	write: (sources: Map<string, string>) => Promise<T>,
	onRawDatabase: (path: string) => void = () => {},
) {
	const directory = await mkdtemp(join(tmpdir(), "paradev-backup-snapshot-"));
	try {
		const device = (await stat(directory)).dev;
		const sources = new Map<string, string>();
		let files = 0;
		let bytes = 0;
		for (const root of manifest.roots) {
			signal?.throwIfAborted();
			if ((await stat(root.path)).dev !== device) continue;
			const copy = join(directory, root.id);
			await cloneTree(root.path, copy, signal);
			if (root.kind !== "repository" && root.kind !== "linked")
				await settleDatabases(root, copy, selection, directory, onRawDatabase);
			root.files = 0;
			root.bytes = 0;
			for await (const entry of walk(
				root.path,
				root.kind,
				"",
				selection,
				false,
				copy,
			))
				if (entry.stat.isFile()) {
					root.files++;
					root.bytes += entry.stat.size;
				}
			files += root.files;
			bytes += root.bytes;
			progress({ phase: "scan", files, bytes });
			sources.set(root.id, copy);
		}
		return await write(sources);
	} finally {
		await run("/bin/chmod", ["-R", "u+rwX", directory]);
		await rm(directory, { recursive: true, force: true });
	}
}
