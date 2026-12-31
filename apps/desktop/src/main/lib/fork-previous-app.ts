import { basename, dirname, join } from "node:path";
import log from "electron-log/main";
import { backupFs } from "./fork-portable-backup/fork-native-fs";

const HEALTHY_AFTER_MS = 10 * 60_000;

/** Where install.sh keeps the bundle that an update replaced. */
export function previousForkAppPath(appPath: string): string {
	return join(dirname(appPath), `.${basename(appPath, ".app")}.previous`);
}

/**
 * Removes the replaced bundle once this version has run for a while with a
 * working window. A version that crashes or hangs before that leaves it for
 * `install.sh --restore`.
 */
export function forgetPreviousForkApp({
	appPath,
	leftovers = () => [],
	healthy,
	delayMs = HEALTHY_AFTER_MS,
}: {
	appPath: () => string;
	/** Other files that only a replaced version used. */
	leftovers?: () => string[];
	healthy: () => boolean;
	delayMs?: number;
}): void {
	const check = setInterval(() => {
		if (!healthy()) return;
		clearInterval(check);
		remove(appPath, leftovers).catch((error) =>
			log.warn("[fork-updates] could not remove the previous app", error),
		);
	}, delayMs);
	check.unref();
}

async function remove(
	appPath: () => string,
	leftovers: () => string[],
): Promise<void> {
	for (const path of [previousForkAppPath(appPath()), ...leftovers()])
		await backupFs.promises.rm(path, { recursive: true, force: true });
}
