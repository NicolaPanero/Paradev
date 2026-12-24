import { isAgentRouted, localDefaultAgents } from "./route-state";

/** Whether a launch that names no account goes through the router. */
export async function forkDefaultIsRouted(
	agent: "claude" | "codex",
	organizationId = process.env.ORGANIZATION_ID,
	home?: string,
): Promise<boolean> {
	if (!organizationId || localDefaultAgents(home).includes(agent)) return false;
	return isAgentRouted(agent, organizationId, home);
}

/** A routed launch spends the router's account, not the local login its env names. */
export async function forkLaunchIsRouted(
	agent: "claude" | "codex",
	env: Record<string, string | undefined>,
): Promise<boolean> {
	return !env.SUPERSET_PINNED_ACCOUNT_ENV && (await forkDefaultIsRouted(agent));
}
