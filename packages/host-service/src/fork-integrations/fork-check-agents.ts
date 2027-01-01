import type {
	ForkFlowAgent,
	ForkFlowConfig,
} from "@superset/shared/fork-integrations";
import { userError } from "@superset/trpc/i18n-error";
import { TRPCError } from "@trpc/server";
import { resolveHostAgentConfig } from "../terminal-agents/agent-config";
import type { HostServiceContext } from "../types";
import { prepareForkJiraLaunch } from "./fork-jira-launch";

const NO_ACCOUNT = ["account_selection_unavailable", "Reconnect account"];

/** Refuses an agent that cannot start on this computer, by its name. */
export async function forkCheckAgent(
	ctx: HostServiceContext,
	agent: string,
	launch: Parameters<typeof prepareForkJiraLaunch>[2],
): Promise<void> {
	try {
		await prepareForkJiraLaunch(ctx, agent, launch);
	} catch (error) {
		if (!(error instanceof TRPCError) || !NO_ACCOUNT.includes(error.message))
			throw error;
		const name = resolveHostAgentConfig(ctx.db, agent)?.label ?? agent;
		throw userError({
			code: "PRECONDITION_FAILED",
			message: `${name} has no account that works. Sign in, or choose another account or agent.`,
			i18nKey: "serverError.forkAgents.noAccount",
			params: { agent: name },
		});
	}
}

export async function forkCheckChatAgents(
	ctx: HostServiceContext,
	agents: (ForkFlowAgent | null | undefined)[],
): Promise<void> {
	for (const chosen of agents) {
		if (!chosen) continue;
		const { agent: name, ...launch } = chosen;
		await forkCheckAgent(ctx, name, { surface: "chat", ...launch });
	}
}

export const forkCheckFlowAgents = (
	ctx: HostServiceContext,
	flow: ForkFlowConfig | null | undefined,
) => forkCheckChatAgents(ctx, [flow?.implementAgent, flow?.reviewAgent]);
