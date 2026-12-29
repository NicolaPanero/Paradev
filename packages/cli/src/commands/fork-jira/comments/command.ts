import { number } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { issueArg, jiraHost, jiraOptions } from "../shared";

export default command({
	description: "Read the comments of a Jira issue, newest first",
	args: [issueArg],
	options: {
		limit: number().int().min(1).max(100).default(10).desc("How many comments"),
		...jiraOptions,
	},
	run: async ({ ctx, args, options }) => {
		const { client, place } = await jiraHost(ctx, options);
		const comments = await client.forkTasks.agentComments.query({
			...place,
			issue: args.issue as string,
			limit: options.limit,
		});
		return {
			data: comments,
			message:
				comments
					.map(
						(comment) =>
							`${comment.author}, ${comment.createdAt}\n${comment.body}`,
					)
					.join("\n\n") || "No comments.",
		};
	},
});
