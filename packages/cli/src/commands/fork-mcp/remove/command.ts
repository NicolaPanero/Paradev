import { command } from "../../../lib/command";
import { localOption, openServer, serverArg } from "../shared";

export default command({
	description: "Remove an MCP server from all agents, with its secret values",
	args: [serverArg],
	options: localOption,
	run: async ({ ctx, args }) => {
		const { client, server } = await openServer(ctx, args.server as string);
		await client.forkMcp.remove.mutate({ name: server.name });
		return {
			data: { name: server.name, removed: true },
			message: `${server.name} was removed.`,
		};
	},
});
