import { command } from "../../../lib/command";
import { placeOptions, pullRequestArg, pullRequestHost } from "../shared";

export default command({
	description: "Read the changes of a pull request",
	args: [pullRequestArg],
	options: placeOptions,
	run: async ({ ctx, args, options }) => {
		const { client, place } = await pullRequestHost(ctx, options, args.number);
		const result = await client.forkScm.agentPullRequestDiff.query(place);
		return {
			data: result,
			message: result.more
				? `${result.diff}\n\nThe diff is longer. Read the rest with git.`
				: result.diff,
		};
	},
});
