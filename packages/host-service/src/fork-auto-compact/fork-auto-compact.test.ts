import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	autoCompactRule,
	forkAutoCompactLaunch,
	forkAutoCompactStore,
} from "./fork-auto-compact";
import { forkAutoCompactDefault } from "./fork-auto-compact-default";
import {
	forkClaudeThresholds,
	withAnnouncedWindow,
} from "./fork-claude-threshold";

let directory: string;
beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), "fork-auto-compact-"));
});
afterEach(() => {
	rmSync(directory, { recursive: true, force: true });
});

test("resetting a Grok override restores the configured value for that agent only", () => {
	const store = forkAutoCompactStore(directory);
	const agent = { id: "grok-work", presetId: "grok" };
	const peer = { id: "grok-personal", presetId: "grok" };
	writeFileSync(
		join(directory, "config.toml"),
		"[session]\nauto_compact_threshold_percent = 72\n",
	);
	const env: NodeJS.ProcessEnv = { GROK_HOME: directory };
	store.write(agent, 61);
	store.write(peer, 68);
	expect(
		forkAutoCompactLaunch(agent, env, "acp", store).env
			.GROK_AUTO_COMPACT_THRESHOLD_PERCENT,
	).toBe("61");
	store.write(agent, null);
	expect(forkAutoCompactLaunch(agent, env, "acp", store)).toEqual({
		env,
		args: [],
	});
	expect(forkAutoCompactDefault("grok", env)).toBe(72);
	expect(store.read(peer)).toBe(68);
});

test("Codex preserves its configuration when passing the limit to ACP or the CLI", () => {
	const store = forkAutoCompactStore(directory);
	const agent = { id: "codex", presetId: "codex" };
	const env = {
		CODEX_CONFIG: '{"model":"example","model_auto_compact_token_limit":300000}',
	};
	store.write(agent, 350000);
	expect(forkAutoCompactDefault("codex", env)).toBe(300000);
	expect(
		JSON.parse(
			forkAutoCompactLaunch(agent, env, "acp", store).env.CODEX_CONFIG,
		),
	).toEqual({
		model: "example",
		model_auto_compact_token_limit: 350000,
	});
	expect(forkAutoCompactLaunch(agent, env, "terminal", store)).toEqual({
		env,
		args: ["-c", "model_auto_compact_token_limit=350000"],
	});
});

test("OpenCode overlays its token reserve and preserves the rest of its inline settings", () => {
	const store = forkAutoCompactStore(directory);
	const agent = { id: "opencode", presetId: "opencode" };
	const env = {
		OPENCODE_CONFIG_CONTENT:
			'{"compaction":{"auto":false,"reserved":27000},"model":"example"}',
	};
	store.write(agent, 43000);
	expect(forkAutoCompactDefault("opencode", env)).toBe(27000);
	expect(
		JSON.parse(
			forkAutoCompactLaunch(agent, env, "acp", store).env
				.OPENCODE_CONFIG_CONTENT,
		),
	).toEqual({
		model: "example",
		compaction: { auto: false, buffer: 43000, reserved: 43000 },
	});
});

test("Claude gets the window that makes it compact at the chosen tokens", () => {
	const store = forkAutoCompactStore(directory);
	const agent = { id: "claude", presetId: "claude" };
	const env: NodeJS.ProcessEnv = {
		CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: "60",
		KEEP: "1",
	};
	store.write(agent, 300_000);
	expect(forkAutoCompactLaunch(agent, env, "acp", store)).toEqual({
		env: { KEEP: "1", CLAUDE_CODE_AUTO_COMPACT_WINDOW: "333000" },
		args: [],
	});
	expect(() => store.write(agent, 66_999)).toThrow(
		"invalid_auto_compact_value",
	);
});

test("a percentage saved for Claude by an older version still applies", () => {
	const store = forkAutoCompactStore(directory);
	const agent = { id: "claude", presetId: "claude" };
	store.write(agent, 60);
	expect(forkAutoCompactLaunch(agent, {}, "acp", store).env).toEqual({
		CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: "60",
	});
	expect(autoCompactRule("claude", store.read(agent))?.unit).toBe("percent");
});

test("Claude's own variables give the default in tokens", () => {
	const settings = (env: object) =>
		writeFileSync(join(directory, "settings.json"), JSON.stringify({ env }));
	const env = { CLAUDE_CONFIG_DIR: directory };
	settings({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: "400000" });
	expect(forkAutoCompactDefault("claude", env)).toBe(367_000);
	settings({
		CLAUDE_CODE_AUTO_COMPACT_WINDOW: "400000",
		CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: "60",
	});
	expect(forkAutoCompactDefault("claude", env)).toBe(228_000);
	settings({ CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: "60" });
	expect(forkAutoCompactDefault("claude", env)).toBeNull();
});

test("the threshold that a Claude chat reports is kept for its account and model", () => {
	const thresholds = forkClaudeThresholds(
		join(directory, "not-made-yet", "thresholds.json"),
	);
	const work = ["claude", "/profiles/work", "opus"];
	const reported = (autoCompactThreshold: number, more = {}) => ({
		autoCompactThreshold,
		autocompactSource: "auto",
		isAutoCompactEnabled: true,
		...more,
	});
	expect(thresholds.resolve(work, null)).toBeNull();
	expect(thresholds.resolve(work, reported(367_000))).toBe(367_000);
	expect(thresholds.resolve(work, null)).toBe(367_000);
	expect(thresholds.resolve(["claude", null, "opus"], null)).toBeNull();

	const ownValue = reported(200_000, { autocompactSource: "env" });
	expect(thresholds.resolve(work, ownValue)).toBe(367_000);

	const raised = { fromWindow: 400_000, toWindow: 694_200 };
	expect(thresholds.resolve(work, reported(661_200, { raised }))).toBe(661_200);
	expect(thresholds.resolve(work, null)).toBe(367_000);
});

test("a chat just opened already shows the smaller window that Claude announces", () => {
	const usage = { autoCompactThreshold: 967_000, isAutoCompactEnabled: true };
	expect(withAnnouncedWindow(usage)).toEqual(usage);
	expect(
		withAnnouncedWindow({ ...usage, autoWindowAhead: 400_000 }),
	).toMatchObject({ autoCompactThreshold: 367_000 });
});
