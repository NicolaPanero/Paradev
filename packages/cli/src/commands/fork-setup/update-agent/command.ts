import { boolean, positional } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

export default command({
	description:
		"Update the command of an agent on this computer. Open chats keep the version they started with",
	args: [
		positional("agent")
			.required()
			.enum("claude", "codex", "cursor", "grok")
			.desc("Agent to update"),
	],
	options: {
		newest: boolean().desc(
			"Take the newest version also when the agent follows its stable channel",
		),
		...localOption,
	},
	run: async ({ ctx, args, options }) => {
		const client = await resolveHostClient(ctx, {});
		const status = await client.forkAgentCli.update.mutate({
			agent: args.agent as "claude" | "codex" | "cursor" | "grok",
			target: options.newest ? "newest" : undefined,
		});
		return {
			data: {
				agent: status.id,
				installed: status.installed,
				latest: status.latest,
				isUpToDate: !status.newer,
			},
			message: status.newer
				? `${status.label} is still ${status.installed}. ${status.latest} is out.`
				: `${status.label} is ${status.installed}.`,
		};
	},
});
