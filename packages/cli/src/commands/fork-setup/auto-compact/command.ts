import { CLIError, positional, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { agentConfigOf } from "../../../lib/fork/agent-choice";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

const UNITS = {
	tokens: "tokens in the chat",
	percent: "% of the context window",
	reserved: "tokens left free",
};

export default command({
	description:
		"Show or change when an agent compacts its chats. A change counts from the next start of the agent",
	args: [positional("agent").required().desc("Agent, by name or ID")],
	options: {
		at: string().desc(
			"Tokens for Claude and Codex, percent for Grok, free tokens for OpenCode, or `default`",
		),
		...localOption,
	},
	run: async ({ ctx, args, options }) => {
		const client = await resolveHostClient(ctx, {});
		const agent = agentConfigOf(
			await client.settings.agentConfigs.list.query(),
			args.agent as string,
		);
		const readRule = () => client.agents.autoCompact.query({ agent: agent.id });
		if (options.at) {
			const value = options.at === "default" ? null : Number(options.at);
			if (value !== null && !Number.isSafeInteger(value))
				throw new CLIError(
					`"${options.at}" is not a number`,
					"Pass a whole number, such as 150000, or default",
				);
			await client.agents.setAutoCompact
				.mutate({ agent: agent.id, value })
				.catch(async (error: Error) => {
					const limit = await readRule();
					if (!limit || !error.message.includes("invalid_auto_compact_value"))
						throw error;
					throw new CLIError(
						`${agent.label} cannot compact at ${value}`,
						limit.unit === "percent"
							? "Pass a percent from 1 to 100"
							: `Pass at least ${limit.min}`,
					);
				});
		}
		const rule = await readRule();
		if (!rule)
			throw new CLIError(`${agent.label} has no setting for compaction`);
		return {
			data: {
				agent: agent.label,
				at: rule.value,
				unit: UNITS[rule.unit],
				lowest: rule.min,
			},
			message:
				rule.value === null
					? `${agent.label} compacts at its own default.`
					: `${agent.label} compacts at ${rule.value} ${UNITS[rule.unit]}.`,
		};
	},
});
