import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { resolveAppHomeDir } from "@superset/agent-setup";
import { writeFileIfChanged } from "@superset/agent-setup/write-file-if-changed";

/** Measured on Claude Code 2.1.358: it compacts this far before its window ends. */
export const CLAUDE_COMPACT_RESERVE = 33_000;
const CLAUDE_OUTPUT_RESERVE = 20_000;
const CLAUDE_MIN_WINDOW = 100_000;
export const CLAUDE_COMPACT_MIN = CLAUDE_MIN_WINDOW - CLAUDE_COMPACT_RESERVE;
const MAX_SAVED = 64;

export interface ClaudeCompactUsage {
	autoCompactThreshold?: number;
	autocompactSource?: string;
	isAutoCompactEnabled?: boolean;
	/** The smaller window that a chat just opened gets with its next message. */
	autoWindowAhead?: number;
}

export const claudeWindowThreshold = (window: number) =>
	Math.max(window, CLAUDE_MIN_WINDOW) - CLAUDE_COMPACT_RESERVE;

/** The percentage can only lower the threshold, and Claude reports it without the percentage. */
export function applyClaudePercent(threshold: number, percent: number | null) {
	if (percent === null) return threshold;
	const usable = threshold + CLAUDE_COMPACT_RESERVE - CLAUDE_OUTPUT_RESERVE;
	return Math.min(threshold, Math.floor((usable * percent) / 100));
}

/** Claude raises the window of one conversation whose fixed part is large. */
const isRaised = (usage: ClaudeCompactUsage) =>
	Object.values(usage).some(
		(value) => !!value && typeof value === "object" && "fromWindow" in value,
	);

export function withAnnouncedWindow<T extends ClaudeCompactUsage>(usage: T): T {
	if (!usage.autoCompactThreshold || !usage.autoWindowAhead) return usage;
	return {
		...usage,
		autoCompactThreshold: Math.min(
			usage.autoCompactThreshold,
			claudeWindowThreshold(usage.autoWindowAhead),
		),
	};
}

/** Claude's own threshold per agent, account and model, kept for chats that cannot say it now. */
export function forkClaudeThresholds(
	file = join(
		resolveAppHomeDir(),
		"fork",
		"auto-compact",
		"claude-thresholds.json",
	),
) {
	const read = (): Record<string, number> => {
		try {
			return JSON.parse(readFileSync(file, "utf8")) ?? {};
		} catch {
			return {};
		}
	};
	const save = (entries: [string, number][]) => {
		try {
			mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
			writeFileIfChanged(
				file,
				JSON.stringify(Object.fromEntries(entries.slice(-MAX_SAVED))),
				0o600,
			);
		} catch {}
	};
	return {
		resolve(
			parts: (string | null)[],
			usage: ClaudeCompactUsage | null,
		): number | null {
			const key = JSON.stringify(parts);
			const { [key]: saved, ...others } = read();
			// "env" is the value that the app itself passed when the chat started.
			const reported =
				usage?.isAutoCompactEnabled && usage.autocompactSource !== "env"
					? usage.autoCompactThreshold
					: undefined;
			if (!usage || !reported)
				return Number.isSafeInteger(saved) ? (saved as number) : null;
			if (reported !== saved && !isRaised(usage))
				save([...Object.entries(others), [key, reported]]);
			return reported;
		},
	};
}
