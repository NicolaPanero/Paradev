import { command } from "../../../lib/command";
import { localOption, openServer, serverArg } from "../shared";

export default command({
	description:
		"Turn off an MCP server for all agents. New chats follow the change",
	args: [serverArg],
	options: localOption,
	run: async ({ ctx, args }) => {
		const { client, server } = await openServer(ctx, args.server as string);
		await client.forkMcp.setEnabled.mutate({
			name: server.name,
			enabled: false,
		});
		return {
			data: { name: server.name, on: false },
			message: `${server.name} is off.`,
		};
	},
});
