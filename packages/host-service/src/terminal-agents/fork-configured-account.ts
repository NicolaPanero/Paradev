const PROFILE_KEYS = ["CLAUDE_CONFIG_DIR", "CODEX_HOME"] as const;

/** An agent config that names its own login stays on it instead of the router. */
export function forkConfiguredAccountPin(config: {
	presetId: string;
	env: Record<string, string>;
}): Record<string, string> {
	const keys =
		config.presetId === "codex" ? [...PROFILE_KEYS].reverse() : PROFILE_KEYS;
	const key = keys.find((name) => config.env[name]);
	return key ? { SUPERSET_PINNED_ACCOUNT_ENV: key } : {};
}
