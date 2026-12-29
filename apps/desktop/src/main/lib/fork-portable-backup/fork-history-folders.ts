import { join } from "node:path";
import { backupFs } from "./fork-native-fs";

const { lstat, readlink, rename, symlink, unlink } = backupFs.promises;

function find(path: string) {
	return lstat(path).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return null;
		throw error;
	});
}

/** The name of the folder that a name leads to, through links to its siblings. */
async function folderBehind(directory: string, name: string) {
	const passed = new Set<string>();
	let current = name;
	while (!passed.has(current)) {
		passed.add(current);
		const path = join(directory, current);
		const entry = await find(path);
		if (!entry) return null;
		const link = entry.isSymbolicLink() ? await readlink(path) : "";
		if (!/^[a-zA-Z0-9-]+$/.test(link)) return current;
		current = link;
	}
	return null;
}

/**
 * Claude deletes a folder that it emptied, and cannot save through a link to a
 * missing folder. So the folder takes the new name and the old name is the link.
 */
export async function renameHistoryFolder(
	directory: string,
	oldName: string,
	newName: string,
) {
	const folder = await folderBehind(directory, oldName);
	if (!folder || folder === newName) return;
	const target = join(directory, newName);
	if (await find(target)) {
		const taken = await folderBehind(directory, newName);
		if (taken && taken !== folder) return;
		await unlink(target);
	}
	await rename(join(directory, folder), target);
	await symlink(newName, join(directory, folder));
}
