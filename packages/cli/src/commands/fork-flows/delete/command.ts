import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { automationArg, findAutomation, localOption } from "../shared";

export default command({
	description:
		"Delete an automation and the list of its runs. Its workspaces stay",
	args: [automationArg],
	options: localOption,
	run: async ({ ctx, args }) => {
		const client = await resolveHostClient(ctx, {});
		const { id, name } = await findAutomation(
			client,
			args.automation as string,
		);
		await client.forkTasks.automationDelete.mutate({ id });
		return { data: { id, deleted: true }, message: `${name} is deleted.` };
	},
});
