interface CheckedAgent {
	id: string;
	installed: string | null;
	latest: string | null;
	newer: boolean;
	command: string | null;
}

const AGENTS = [
	{ id: "claude", label: "Claude Code" },
	{ id: "codex", label: "Codex" },
] as const;

/** The daily check adds the newest version; without it only the installed one shows. */
export function privateHostAgents(
	reported: { claude: string | null; codex: string | null },
	checked: readonly CheckedAgent[] = [],
) {
	return AGENTS.map(({ id, label }) => {
		const check = checked.find((agent) => agent.id === id);
		return {
			id,
			label,
			installed: check?.installed ?? reported[id],
			latest: check?.newer ? check.latest : null,
			command: check?.newer ? check.command : null,
		};
	});
}
