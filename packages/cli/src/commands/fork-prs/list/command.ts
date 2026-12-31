import { string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { placeOptions, pullRequestHost, pullRequestLine } from "../shared";

export default command({
	description: "List the pull requests of the repository of a workspace",
	options: {
		state: string()
			.enum("open", "closed", "all")
			.default("open")
			.desc("Which ones"),
		...placeOptions,
	},
	run: async ({ ctx, options }) => {
		const { client, place } = await pullRequestHost(ctx, options);
		const result = await client.forkScm.agentPullRequests.query({
			workspaceId: place.workspaceId,
			state: options.state,
		});
		return {
			data: result,
			message: result.pullRequests.length
				? [
						...result.pullRequests.map(pullRequestLine),
						...(result.more ? ["There are more pull requests."] : []),
					].join("\n")
				: "No pull requests.",
		};
	},
});
