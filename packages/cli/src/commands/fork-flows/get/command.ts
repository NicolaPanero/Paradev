import { command } from "../../../lib/command";
import { readHostLists } from "../../../lib/fork/host-lists";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import {
	automationArg,
	findAutomation,
	localOption,
	showAutomation,
} from "../shared";

export default command({
	description: "Show every setting of an automation",
	args: [automationArg],
	options: localOption,
	run: async ({ ctx, args }) => {
		const client = await resolveHostClient(ctx, {});
		const { id } = await findAutomation(client, args.automation as string);
		return {
			data: await showAutomation(client, await readHostLists(client), id),
		};
	},
});
