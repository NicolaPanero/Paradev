import { boolean, positional } from "@superset/cli-framework";
import type { CliContext } from "../../lib/command";
import { pick } from "../../lib/fork/pick";
import { resolveHostClient } from "../../lib/resolve-host-client";

export const serverArg = positional("server")
	.required()
	.desc("Name of the server");
export const localOption = {
	local: boolean().desc("The servers are on this machine (always the case)"),
};

export async function openServer(ctx: CliContext, wanted: string) {
	const client = await resolveHostClient(ctx, {});
	const { servers } = await client.forkMcp.list.query();
	return {
		client,
		server: pick(
			servers.map((server) => ({ ...server, id: server.name })),
			wanted,
			"server",
			(server) => [server.name],
		),
	};
}
