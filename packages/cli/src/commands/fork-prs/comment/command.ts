import { number, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import {
	bodyOptions,
	placeOptions,
	pullRequestArg,
	pullRequestHost,
	readBody,
} from "../shared";

export default command({
	description: "Write a comment on a pull request, or on a line of its code",
	args: [pullRequestArg],
	options: {
		...bodyOptions,
		path: string().desc("File of the comment, as the diff names it"),
		line: number().int().min(1).desc("Line of the new version of the file"),
		...placeOptions,
	},
	run: async ({ ctx, args, options }) => {
		const body = readBody(options);
		const { client, place } = await pullRequestHost(ctx, options, args.number);
		const result = await client.forkScm.agentReview.mutate({
			...place,
			review: {
				action: "comment",
				body,
				path: options.path ?? undefined,
				line: options.line ?? undefined,
			},
		});
		return { data: result, message: `Comment added to #${result.number}.` };
	},
});
