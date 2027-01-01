import { CLIError, positional } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

const ACTIONS = ["retry", "dismiss", "cancel"] as const;

export default command({
	description:
		"Decide about an event of a bot: try a failed one again, dismiss it, or cancel one that waits",
	args: [
		positional("event").required().desc("Event ID (see: fork-bots get)"),
		positional("action").required().desc("retry, dismiss or cancel"),
	],
	options: localOption,
	run: async ({ ctx, args }) => {
		const { event: eventId, action: wanted } = args as {
			event: string;
			action: string;
		};
		const action = ACTIONS.find((item) => item === wanted);
		if (!action)
			throw new CLIError(
				`"${wanted}" is not possible for an event`,
				`Pass ${ACTIONS.join(", ")}`,
			);
		const client = await resolveHostClient(ctx, {});
		await client.forkTasks.botEventAction.mutate({ eventId, action });
		return {
			data: { event: eventId, action },
			message: `Done: ${action}.`,
		};
	},
});
