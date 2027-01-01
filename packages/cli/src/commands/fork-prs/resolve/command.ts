import { boolean } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import {
	commentArg,
	placeOptions,
	pullRequestHost,
	pullRequestOption,
} from "../shared";

export default command({
	description: "Close a thread of a pull request, or open it again",
	args: [commentArg],
	options: {
		undo: boolean().desc("Open the thread again"),
		...pullRequestOption,
		...placeOptions,
	},
	run: async ({ ctx, args, options }) => {
		const { client, place } = await pullRequestHost(ctx, options, options.pr);
		const result = await client.forkScm.agentReview.mutate({
			...place,
			review: {
				action: options.undo ? "unresolve" : "resolve",
				commentId: args.comment as string,
			},
		});
		return {
			data: result,
			message: `Thread ${options.undo ? "opened again" : "closed"} on #${result.number}.`,
		};
	},
});
