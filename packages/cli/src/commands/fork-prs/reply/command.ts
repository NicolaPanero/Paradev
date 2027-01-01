import { command } from "../../../lib/command";
import {
	bodyOptions,
	commentArg,
	placeOptions,
	pullRequestHost,
	pullRequestOption,
	readBody,
} from "../shared";

export default command({
	description: "Answer a comment of a pull request",
	args: [commentArg],
	options: { ...bodyOptions, ...pullRequestOption, ...placeOptions },
	run: async ({ ctx, args, options }) => {
		const body = readBody(options);
		const { client, place } = await pullRequestHost(ctx, options, options.pr);
		const result = await client.forkScm.agentReview.mutate({
			...place,
			review: { action: "reply", body, commentId: args.comment as string },
		});
		return { data: result, message: `Answer added to #${result.number}.` };
	},
});
