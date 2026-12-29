import { realpath } from "node:fs/promises";
import type { ResolvedHostAgentConfig } from "../../../terminal-agents/agent-config";
import {
	agentAccountOptions,
	selectedAccountEnv,
} from "../agents/account-selection";
import { discoverCodexHomes } from "../usage/profiles";

/**
 * The environment that finds the files of a chat in its account. Reading needs
 * no login, so a chat can leave an account that is signed out or expired.
 */
export function chatSourceAccountEnv(
	config: ResolvedHostAgentConfig,
	selection: string | null,
): Promise<Record<string, string>> {
	return selectedAccountEnv(config, {}, selection, {
		options: agentAccountOptions,
		codexHomes: discoverCodexHomes,
		canonical: (path) => realpath(path),
		ambientEnv: {},
		validate: async () => {},
	});
}
