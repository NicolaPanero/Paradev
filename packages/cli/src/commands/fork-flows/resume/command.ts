import { string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { automationArg, findAutomation, localOption } from "../shared";

export default command({
	description: "Turn an automation on",
	args: [automationArg],
	options: {
		backlog: string()
			.enum("run", "skip")
			.desc(
				"What to do with the events that came while it was off (default: skip them, or run them when it paused by itself)",
			),
		...localOption,
	},
	run: async ({ ctx, args, options }) => {
		const client = await resolveHostClient(ctx, {});
		const { id, name } = await findAutomation(
			client,
			args.automation as string,
		);
		await client.forkTasks.automationEnable.mutate({
			id,
			enabled: true,
			backlog: options.backlog,
		});
		return { data: { id, on: true }, message: `${name} is on.` };
	},
});
