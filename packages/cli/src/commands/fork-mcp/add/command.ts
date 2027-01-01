import { boolean, CLIError, positional, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

export default command({
	description:
		"Add an MCP server for all agents. The user adds a secret header or variable in Settings > Fork Settings > MCP servers",
	args: [
		positional("name")
			.required()
			.desc("Name of the server: letters, digits, - and _"),
	],
	options: {
		url: string().desc("Address of a remote server"),
		sse: boolean().desc("The remote server uses SSE, not HTTP"),
		command: string().desc("Program of a local server"),
		arg: string().variadic().desc("Argument of the program. Repeatable"),
		off: boolean().desc("Add it turned off"),
		...localOption,
	},
	run: async ({ ctx, args, options }) => {
		const name = args.name as string;
		if (!options.url === !options.command)
			throw new CLIError("No server", "Pass --url or --command, not both");
		const client = await resolveHostClient(ctx, {});
		const shared = { name, enabled: !options.off };
		await client.forkMcp.save.mutate({
			server: options.command
				? {
						...shared,
						transport: "stdio",
						command: options.command,
						args: options.arg ?? [],
						env: [],
					}
				: {
						...shared,
						transport: options.sse ? "sse" : "http",
						url: options.url as string,
						headers: [],
					},
		});
		const status = await client.forkMcp.status.query({ name });
		return {
			data: {
				name,
				on: shared.enabled,
				state: status?.state ?? null,
				...(status?.state === "offline" ? { problem: status.message } : {}),
			},
			message:
				status?.state === "offline"
					? `${name} was added, but it does not answer: ${status.message}`
					: `${name} was added. New chats get it.`,
		};
	},
});
