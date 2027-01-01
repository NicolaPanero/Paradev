import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { accountArg, agentArg, localOption, readAccount } from "../shared";

export default command({
	description:
		"Choose the account that new chats, flows and terminals of an agent use. Open chats keep theirs",
	args: [agentArg, accountArg],
	options: localOption,
	run: async ({ ctx, args }) => {
		const client = await resolveHostClient(ctx, {});
		const account = await readAccount(client, args);
		await client.usage.setDefaultAccount.mutate({ ...account, isolated: true });
		return {
			data: { agent: account.agent, default: args.account },
			message: `New ${account.agent} chats use ${args.account}.`,
		};
	},
});
