import { mkdirSync } from "node:fs";
import { join } from "node:path";

export function isolateForkTestHome(
	root: string,
	env: NodeJS.ProcessEnv = process.env,
) {
	const home = join(root, "user");
	mkdirSync(home, { mode: 0o700, recursive: true });
	env.HOME = home;
	env.USERPROFILE = home;
	for (const key of [
		"CLAUDE_CONFIG_DIR",
		"CODEX_HOME",
		"XDG_CONFIG_HOME",
		"XDG_STATE_HOME",
		"XDG_DATA_HOME",
		"XDG_CACHE_HOME",
		"OPENCODE_DB",
		"GROK_HOME",
		"CURSOR_AGENT_HOME",
		"GH_CONFIG_DIR",
		"GIT_CONFIG_GLOBAL",
		"GIT_ASKPASS",
		"ANTHROPIC_API_KEY",
		"ANTHROPIC_AUTH_TOKEN",
		"CLAUDE_CODE_OAUTH_TOKEN",
		"CODEX_API_KEY",
		"OPENAI_API_KEY",
		"GH_TOKEN",
		"GITHUB_TOKEN",
		"SSH_AUTH_SOCK",
	])
		delete env[key];
	return env;
}
