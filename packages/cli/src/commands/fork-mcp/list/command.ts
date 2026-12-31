import { boolean } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

export default command({
	description:
		"List the MCP servers of all agents, without the values of headers, variables and arguments",
	options: {
		check: boolean().desc("Also connect to each server and list its tools"),
		...localOption,
	},
	run: async ({ ctx, options }) => {
		const client = await resolveHostClient(ctx, {});
		const { servers } = await client.forkMcp.list.query();
		const data = await Promise.all(
			servers.map(async (server) => {
				const status =
					options.check && server.enabled
						? await client.forkMcp.status.query({ name: server.name })
						: null;
				return {
					name: server.name,
					on: server.enabled,
					runs:
						server.transport === "stdio"
							? server.command
							: server.url.replace(/[?#].*$/, ""),
					secretNames: server.secretNames,
					...(status?.state === "online"
						? { state: "online", tools: status.tools.map(({ name }) => name) }
						: {}),
					...(status?.state === "offline"
						? { state: "offline", problem: status.message }
						: {}),
				};
			}),
		);
		return {
			data,
			message:
				data
					.map((server) =>
						[
							server.on ? "on " : "off",
							server.name,
							server.runs,
							server.problem ?? server.state,
						]
							.filter(Boolean)
							.join("  "),
					)
					.join("\n") || "No MCP servers.",
		};
	},
});
