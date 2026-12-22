import type { ForkAgentCliUpdateRow } from "../../components/ForkAgentCliUpdateToast/ForkAgentCliUpdateToast";

interface Status extends ForkAgentCliUpdateRow {
	newer: boolean;
	snoozed: boolean;
	newest?: { version: string; command: string | null; snoozed: boolean } | null;
}

/** An update on the followed channel comes first; the latest channel shows once that is done. */
export function forkAgentCliDue(agents: Status[]): ForkAgentCliUpdateRow[] {
	return agents.flatMap((agent) => {
		if (agent.newer) return agent.snoozed ? [] : [agent];
		const { newest } = agent;
		return newest && !newest.snoozed
			? [
					{
						...agent,
						latest: newest.version,
						command: newest.command,
						target: "newest" as const,
					},
				]
			: [];
	});
}
