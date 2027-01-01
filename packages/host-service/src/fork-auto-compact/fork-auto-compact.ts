import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { resolveAppHomeDir } from "@superset/agent-setup";
import { writeFileIfChanged } from "@superset/agent-setup/write-file-if-changed";
import {
	type ParseError,
	parse as parseJsonc,
} from "jsonc-parser/lib/esm/main.js";
import {
	CLAUDE_COMPACT_MIN,
	CLAUDE_COMPACT_RESERVE,
} from "./fork-claude-threshold";

type Unit = "percent" | "tokens" | "reserved";
type Rule = { unit: Unit; min: number };
type Agent = { id: string; presetId: string };

const rules: Record<string, Rule> = {
	claude: { unit: "tokens", min: CLAUDE_COMPACT_MIN },
	codex: { unit: "tokens", min: 1 },
	grok: { unit: "percent", min: 1 },
	opencode: { unit: "reserved", min: 0 },
};

/** Before 2.2.0 the value for Claude was a percentage; a saved one still applies. */
const isClaudePercent = (presetId: string, value: number) =>
	presetId === "claude" && value <= 100;

export function autoCompactRule(
	presetId: string,
	value: number | null = null,
): Rule | null {
	if (value !== null && isClaudePercent(presetId, value))
		return { unit: "percent", min: 1 };
	return Object.hasOwn(rules, presetId) ? (rules[presetId] ?? null) : null;
}

export function validAutoCompactValue(
	presetId: string,
	value: unknown,
): value is number {
	if (typeof value !== "number" || !Number.isSafeInteger(value)) return false;
	const rule = autoCompactRule(presetId, value);
	return (
		!!rule && value >= rule.min && (rule.unit !== "percent" || value <= 100)
	);
}

export function forkAutoCompactStore(
	directory = join(resolveAppHomeDir(), "fork", "auto-compact"),
) {
	const file = (id: string) =>
		join(directory, `${createHash("sha256").update(id).digest("hex")}.json`);
	return {
		read(agent: Agent): number | null {
			try {
				const saved = JSON.parse(readFileSync(file(agent.id), "utf8"));
				return saved?.presetId === agent.presetId &&
					validAutoCompactValue(agent.presetId, saved.value)
					? saved.value
					: null;
			} catch {
				return null;
			}
		},
		write(agent: Agent, value: number | null): void {
			if (
				!autoCompactRule(agent.presetId) ||
				(value !== null && !validAutoCompactValue(agent.presetId, value))
			)
				throw new Error("invalid_auto_compact_value");
			const path = file(agent.id);
			if (value === null) {
				rmSync(path, { force: true });
				return;
			}
			mkdirSync(directory, { recursive: true, mode: 0o700 });
			writeFileIfChanged(
				path,
				JSON.stringify({ presetId: agent.presetId, value }),
				0o600,
			);
		},
	};
}

export function forkAutoCompactLaunch<T extends NodeJS.ProcessEnv>(
	agent: Agent | null,
	env: T,
	surface: "acp" | "terminal",
	store = forkAutoCompactStore(),
): { env: T; args: string[] } {
	const value = agent && store.read(agent);
	if (value === null) return { env, args: [] };
	switch (agent?.presetId) {
		case "claude": {
			if (isClaudePercent(agent.presetId, value))
				return {
					env: { ...env, CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: String(value) },
					args: [],
				};
			const launch: NodeJS.ProcessEnv = {
				...env,
				CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(value + CLAUDE_COMPACT_RESERVE),
			};
			delete launch.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE;
			return { env: launch as T, args: [] };
		}
		case "grok":
			return {
				env: { ...env, GROK_AUTO_COMPACT_THRESHOLD_PERCENT: String(value) },
				args: [],
			};
		case "codex": {
			const key = "model_auto_compact_token_limit";
			if (surface === "terminal")
				return { env, args: ["-c", `${key}=${value}`] };
			const config = env.CODEX_CONFIG ? JSON.parse(env.CODEX_CONFIG) : {};
			return {
				env: {
					...env,
					CODEX_CONFIG: JSON.stringify({ ...config, [key]: value }),
				},
				args: [],
			};
		}
		case "opencode": {
			const errors: ParseError[] = [];
			const config = env.OPENCODE_CONFIG_CONTENT
				? parseJsonc(env.OPENCODE_CONFIG_CONTENT, errors, {
						allowTrailingComma: true,
					})
				: {};
			if (
				errors.length ||
				!config ||
				typeof config !== "object" ||
				Array.isArray(config)
			)
				throw new Error("invalid_opencode_config");
			const compaction = {
				...config.compaction,
				reserved: value,
				buffer: value,
			};
			return {
				env: {
					...env,
					OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...config, compaction }),
				},
				args: [],
			};
		}
		default:
			return { env, args: [] };
	}
}
