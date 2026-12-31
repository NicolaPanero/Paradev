import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { automationArg, findAutomation, localOption } from "../shared";

export default command({
	description: "Turn an automation off. The runs that already started go on",
	args: [automationArg],
	options: localOption,
	run: async ({ ctx, args }) => {
		const client = await resolveHostClient(ctx, {});
		const { id, name } = await findAutomation(
			client,
			args.automation as string,
		);
		await client.forkTasks.automationEnable.mutate({ id, enabled: false });
		return { data: { id, on: false }, message: `${name} is off.` };
	},
});
