import { describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCodexWrapperExecLine } from "./agent-wrappers-claude-codex-opencode";
import { buildClaudeRouterBlock } from "./agent-wrappers-common";
import { withForkPinnedClaudeAccount } from "./fork-pinned-router";

const USER_HOME = mkdtempSync(join(tmpdir(), "fork-pinned-router-"));
const BIN = join(USER_HOME, "superset");
writeFileSync(BIN, "#!/bin/sh\n", { mode: 0o755 });

function routedHome(agent: string) {
	const home = mkdtempSync(join(tmpdir(), "fork-pinned-state-"));
	mkdirSync(join(home, "state"));
	writeFileSync(
		join(home, "state", `agent-router-${agent}-org-1`),
		"https://router.test",
	);
	return home;
}

function bash(script: string, env: Record<string, string>) {
	return execFileSync("bash", ["-c", script], {
		cwd: USER_HOME,
		env: {
			PATH: process.env.PATH ?? "",
			HOME: USER_HOME,
			SUPERSET_ORGANIZATION_ID: "org-1",
			...env,
		},
		encoding: "utf-8",
	});
}

describe("a launch pinned to one account", () => {
	it("keeps Claude on the chosen login and still loads its setup token", () => {
		const profile = mkdtempSync(join(USER_HOME, ".claude-paradev-"));
		writeFileSync(join(profile, ".paradev-setup-token"), "setup-token");
		const script = `${withForkPinnedClaudeAccount(buildClaudeRouterBlock(BIN, "placeholder"))}printf '%s|%s|%s' "$ANTHROPIC_BASE_URL" "$CLAUDE_CODE_OAUTH_TOKEN" "\${_superset_claude_args[*]}"`;
		const env = {
			SUPERSET_HOME_DIR: routedHome("claude"),
			CLAUDE_CONFIG_DIR: profile,
		};
		expect(bash(script, env)).toStartWith("https://router.test/claude||");
		expect(
			bash(script, {
				...env,
				SUPERSET_PINNED_ACCOUNT_ENV: "CLAUDE_CONFIG_DIR",
			}),
		).toBe("|setup-token|");
	});

	it("keeps Codex on the chosen login", () => {
		const fake = join(USER_HOME, "codex");
		writeFileSync(fake, `#!/bin/bash\nprintf '%s\\n' "$@"\n`, { mode: 0o755 });
		const script = `REAL_BIN=${fake}\n${buildCodexWrapperExecLine(join(USER_HOME, "missing-notify.sh"), BIN)}`;
		const env = { SUPERSET_HOME_DIR: routedHome("codex") };
		expect(bash(script, env)).toContain("paradev-router");
		expect(
			bash(script, { ...env, SUPERSET_PINNED_ACCOUNT_ENV: "CODEX_HOME" }),
		).not.toContain("paradev-router");
	});

	it("does not take the other agent off the router", () => {
		const script = `${withForkPinnedClaudeAccount(buildClaudeRouterBlock(BIN, "placeholder"))}printf '%s' "$ANTHROPIC_BASE_URL"`;
		expect(
			bash(script, {
				SUPERSET_HOME_DIR: routedHome("claude"),
				SUPERSET_PINNED_ACCOUNT_ENV: "CODEX_HOME",
			}),
		).toBe("https://router.test/claude");
	});
});
