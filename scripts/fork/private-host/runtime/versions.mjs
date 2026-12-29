import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const TAG = /^desktop-v[\w.+-]+$/;
const REFRESH_MS = 10 * 60_000;

/** Packages built before the tag was stored use the folder the guide unpacks them in. */
export function releaseTag(prefix) {
	let tag = basename(prefix);
	try {
		tag = readFileSync(join(prefix, "share/release-tag"), "utf8").trim();
	} catch (error) {
		if (error.code !== "ENOENT") throw error;
	}
	return TAG.test(tag) ? tag : null;
}

async function installedVersion(command) {
	try {
		const { stdout } = await run(command, ["--version"], { timeout: 10_000 });
		return /\d+\.\d+\.\d+(?:-[\w.-]+)?/.exec(stdout)?.[0] ?? null;
	} catch {
		return null;
	}
}

/** Answers at once with the last known versions and refreshes them in the background. */
export function agentVersions({
	read = installedVersion,
	now = Date.now,
} = {}) {
	let versions = { claude: null, codex: null };
	let readAt = Number.NEGATIVE_INFINITY;
	const refresh = async () => {
		const [claude, codex] = await Promise.all([read("claude"), read("codex")]);
		versions = { claude, codex };
	};
	return () => {
		if (now() - readAt >= REFRESH_MS) {
			readAt = now();
			void refresh();
		}
		return versions;
	};
}
