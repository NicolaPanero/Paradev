import { createHash } from "node:crypto";
import { lstat, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";

async function workspacePath(cwd: string) {
	try {
		return await realpath(cwd);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		return cwd;
	}
}

/**
 * A restored backup links the hash of a workspace's new path to the hash
 * directory of its old one. Only such a link, to a sibling inside the chats
 * folder, is followed; any other link stays for the caller to reject.
 */
async function resolveRestoredHashLink(root: string, hashDir: string) {
	try {
		if (!(await lstat(hashDir)).isSymbolicLink()) return hashDir;
		const chats = await realpath(join(root, "chats"));
		const real = await realpath(hashDir);
		return dirname(real) === chats ? real : hashDir;
	} catch {
		return hashDir;
	}
}

export async function forkCursorCliDirectory(
	root: string,
	sessionId: string,
	cwd: string,
	from: "cli" | "acp",
) {
	const canonical = await workspacePath(cwd);
	const directory = (path: string) =>
		join(
			root,
			"chats",
			createHash("md5").update(path).digest("hex"),
			sessionId,
		);
	const resolve = async (dir: string) =>
		join(await resolveRestoredHashLink(root, dirname(dir)), sessionId);
	const target = await resolve(directory(canonical));
	if (from === "cli" && canonical !== cwd) {
		try {
			await lstat(join(target, "store.db"));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
			return resolve(directory(cwd));
		}
	}
	return target;
}

export async function forkCursorWorkspaceMatches(stored: unknown, cwd: string) {
	return (
		typeof stored === "string" &&
		(await workspacePath(stored)) === (await workspacePath(cwd))
	);
}
