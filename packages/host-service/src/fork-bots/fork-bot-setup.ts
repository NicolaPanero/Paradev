import { randomUUID } from "node:crypto";
import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ForkBotRelay } from "./fork-bot-login";

/** The agent can write in its home, so a link that it left there is not followed. */
export function forkWriteSettings(home: string, name: string, content: string) {
	const temp = join(home, randomUUID());
	writeFileSync(temp, content, { mode: 0o600, flag: "wx" });
	renameSync(temp, join(home, name));
}

export function forkSetUpClaude({
	home,
	url,
	token,
}: Omit<ForkBotRelay, "token"> & { token?: string }): NodeJS.ProcessEnv {
	return {
		ANTHROPIC_BASE_URL: url,
		...(token ? { ANTHROPIC_API_KEY: token } : {}),
		CLAUDE_AGENT_ACP_PROTOCOL: "v1",
		CLAUDE_CONFIG_DIR: home,
		CLAUDE_CODE_TMPDIR: home,
		CLAUDE_CODE_THINKING_DISPLAY: "summarized",
		CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
	};
}

export function forkSetUpCodex({
	home,
	url,
	token,
}: ForkBotRelay): NodeJS.ProcessEnv {
	forkWriteSettings(
		home,
		"config.toml",
		`model_provider = "bot"
web_search = "disabled"
[model_providers.bot]
name = "Bot"
base_url = "${url}/v1"
wire_api = "responses"
env_key = "OPENAI_API_KEY"
supports_websockets = false
[shell_environment_policy]
inherit = "core"
`,
	);
	return {
		CODEX_HOME: home,
		OPENAI_BASE_URL: `${url}/v1`,
		OPENAI_API_KEY: token,
		CODEX_API_KEY: token,
	};
}
