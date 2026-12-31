import { positional } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { accountArg, agentArg, localOption, readAccount } from "../shared";

export default command({
	description: "Change the name that an account has in the app",
	args: [
		agentArg,
		accountArg,
		positional("name").required().desc("New name, up to 64 characters"),
	],
	options: localOption,
	run: async ({ ctx, args }) => {
		const client = await resolveHostClient(ctx, {});
		const account = await readAccount(client, args);
		const label = (args.name as string).trim();
		await client.usage.setAccountAlias.mutate({ ...account, label });
		return {
			data: { agent: account.agent, account: label },
			message: `${args.account} is now called ${label}.`,
		};
	},
});
