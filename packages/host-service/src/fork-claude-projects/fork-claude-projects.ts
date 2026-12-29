import {
	readdirSync,
	readlinkSync,
	realpathSync,
	statSync,
	unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { claudeConfigDirCandidates } from "@superset/agent-setup/claude-project-links";
import { forkAccountRegistry } from "../trpc/router/usage/fork-account-registry";

const CHECK_MS = 60_000;

function claudeProjectFolders(): string[] {
	const configDirs = claudeConfigDirCandidates();
	try {
		for (const account of forkAccountRegistry().list())
			if (account.agent === "claude") configDirs.push(account.selection);
	} catch {}
	const folders = new Set<string>();
	for (const configDir of configDirs) {
		try {
			folders.add(realpathSync(join(configDir, "projects")));
		} catch {}
	}
	return [...folders];
}

function projectLinks(projects: string): string[] {
	try {
		return readdirSync(projects, { withFileTypes: true })
			.filter((entry) => entry.isSymbolicLink())
			.map((entry) => join(projects, entry.name));
	} catch {
		return [];
	}
}

/** Returns how many links between two project folders are left. */
export function removeBrokenProjectLinks(projects: string): number {
	let left = 0;
	for (const link of projectLinks(projects)) {
		try {
			if (!/^[a-zA-Z0-9-]+$/.test(readlinkSync(link))) continue;
			if (statSync(link, { throwIfNoEntry: false })) left++;
			else unlinkSync(link);
		} catch {}
	}
	return left;
}

const isTestRun = () =>
	process.env.NODE_ENV === "test" ||
	process.env.NODE_TEST_CONTEXT !== undefined;

/**
 * Backups restored before 2.2.0 linked the new name of a project folder to the
 * old one. Claude deletes a folder once its conversations expire, at any time
 * while it runs, and then saves nothing through the link: chats lose their
 * history and cannot compact. Without the link it makes the folder again.
 */
export function startForkClaudeProjectRepair(
	folders = isTestRun() ? [] : claudeProjectFolders(),
	checkMs = CHECK_MS,
): () => void {
	const repair = () =>
		folders.reduce(
			(left, folder) => left + removeBrokenProjectLinks(folder),
			0,
		);
	if (!repair()) return () => {};
	const timer = setInterval(() => {
		if (!repair()) clearInterval(timer);
	}, checkMs);
	timer.unref?.();
	return () => clearInterval(timer);
}
