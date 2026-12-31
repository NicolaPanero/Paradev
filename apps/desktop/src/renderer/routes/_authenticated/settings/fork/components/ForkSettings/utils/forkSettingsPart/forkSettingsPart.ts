export type ForkSettingsPart =
	| "interface"
	| "storage"
	| "agent-updates"
	| "connections"
	| "mcp-servers";

export function forkSettingsPartId(part: ForkSettingsPart) {
	return `fork-settings-${part}`;
}

export function showForkSettingsPart(part: string) {
	const element = document.getElementById(
		forkSettingsPartId(part as ForkSettingsPart),
	);
	element?.scrollIntoView({ block: "start" });
	element?.focus({ preventScroll: true });
}
