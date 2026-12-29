/**
 * A launch pinned to one account (SUPERSET_PINNED_ACCOUNT_ENV) must use that
 * login, so it never goes through the router.
 */
function withLineAfter(block: string, marker: string, line: string): string {
	if (block.split(marker).length !== 2)
		throw new Error(`router block no longer has "${marker.trim()}"`);
	return block.replace(marker, () => `${marker}${line}`);
}

function withLineBefore(block: string, marker: string, line: string): string {
	if (block.split(marker).length !== 2)
		throw new Error(`router block no longer has "${marker.trim()}"`);
	return block.replace(marker, () => `${line}${marker}`);
}

export function withForkPinnedClaudeAccount(routerBlock: string): string {
	return withLineBefore(
		routerBlock,
		'if [ -n "$superset_router_url" ] && ! _superset_own_claude_setup',
		'if [ "$SUPERSET_PINNED_ACCOUNT_ENV" = "CLAUDE_CONFIG_DIR" ]; then superset_router_url=""; fi\n',
	);
}

export function withForkPinnedCodexAccount(execBlock: string): string {
	return withLineAfter(
		execBlock,
		"_superset_configure_router() {\n",
		`  [ "\${SUPERSET_PINNED_ACCOUNT_ENV:-}" != "CODEX_HOME" ] || return 0\n`,
	);
}
