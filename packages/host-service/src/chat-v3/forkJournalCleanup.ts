import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	type ChatDb,
	pruneStoredSessionEvents,
	pruneStoredToolCalls,
} from "@superset/chat-runtime";

const DELAY_MS = 30_000;
type Prune = (db: ChatDb) => Promise<number>;

function pruneOnce(
	db: ChatDb,
	dataDir: string,
	cleanup: { marker: string; label: string; prune: Prune },
	delayMs: number,
): void {
	const marker = join(dataDir, cleanup.marker);
	if (existsSync(marker)) return;
	const timer = setTimeout(() => {
		cleanup
			.prune(db)
			.then((removed) => {
				writeFileSync(marker, `${new Date().toISOString()} ${removed}\n`);
				console.log(`[chat-v3] removed ${removed} superseded ${cleanup.label}`);
			})
			.catch((error: unknown) => {
				console.warn(`[chat-v3] cleanup of ${cleanup.label} failed:`, error);
			});
	}, delayMs);
	timer.unref?.();
}

/**
 * Removes the session events that newer ones superseded, once per chat
 * database and in the background, after the host has settled.
 */
export function pruneSessionEventsOnce(
	db: ChatDb,
	dataDir: string,
	prune: Prune = pruneStoredSessionEvents,
	delayMs = DELAY_MS,
): void {
	const marker = "fork-session-events-pruned-v1";
	pruneOnce(db, dataDir, { marker, label: "session events", prune }, delayMs);
}

export function pruneToolCallsOnce(
	db: ChatDb,
	dataDir: string,
	prune: Prune = pruneStoredToolCalls,
	delayMs = 2 * DELAY_MS,
): void {
	const marker = "fork-tool-calls-pruned-v1";
	pruneOnce(
		db,
		dataDir,
		{ marker, label: "tool call snapshots", prune },
		delayMs,
	);
}
