import {
	agentLaunchEnv,
	resolveHostAgentConfig,
} from "../../../../terminal-agents/agent-config";
import { applyForkLaunchChoices } from "../../agents/fork-launch";
import type { WorkspaceNamingAgentContext } from "./ai-workspace-names";

/** The naming run uses the account the workspace was created with. */
export async function namingAccountCommand<
	T extends { env: Record<string, string> },
>(context: WorkspaceNamingAgentContext, command: T): Promise<T> {
	const launch = await applyForkLaunchChoices(context.db, {
		agent: context.agent,
		workspaceId: "naming",
		prompt: "",
		accountSelection: context.accountSelection,
	});
	const config = resolveHostAgentConfig(context.db, context.agent);
	const env =
		launch.launchSnapshot?.env ??
		(config ? agentLaunchEnv(context.db, config) : undefined);
	if (!env) return command;
	return { ...command, env: { ...command.env, ...env } };
}
