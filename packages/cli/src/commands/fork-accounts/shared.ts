import { boolean, positional } from "@superset/cli-framework";
import { accountOf } from "../../lib/fork/agent-choice";
import type { HostServiceClient } from "../../lib/host-target";

export const agentArg = positional("agent")
	.required()
	.enum("claude", "codex")
	.desc("Agent of the account");
export const accountArg = positional("account")
	.required()
	.desc("Account, by its name in the app");
export const localOption = {
	local: boolean().desc("The accounts are on this machine (always the case)"),
};

export async function readAccount(
	client: HostServiceClient,
	args: Record<string, unknown>,
) {
	const agent = args.agent as "claude" | "codex";
	return {
		agent,
		selection: (await accountOf(client, agent, args.account as string)) ?? null,
	};
}
