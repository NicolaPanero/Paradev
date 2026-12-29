import { CLIError, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { issueArg, jiraHost, jiraOptions, readText } from "../shared";

export default command({
	description: "Write a comment on a Jira issue",
	args: [issueArg],
	options: {
		body: string().desc("Text of the comment, in Markdown"),
		bodyFile: string().desc("File with the text, or - for stdin"),
		...jiraOptions,
	},
	run: async ({ ctx, args, options }) => {
		const body = readText(options.body, options.bodyFile)?.trim();
		if (!body) throw new CLIError("No text", "Pass --body or --body-file");
		const { client, place } = await jiraHost(ctx, options);
		const result = await client.forkTasks.agentComment.mutate({
			...place,
			issue: args.issue as string,
			body,
		});
		return { data: result, message: `Comment added to ${result.key}.` };
	},
});
