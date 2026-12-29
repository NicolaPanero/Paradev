import { command } from "../../../lib/command";
import { issueArg, issueLine, jiraHost, jiraOptions } from "../shared";

export default command({
	description: "Read a Jira issue with its description",
	args: [issueArg],
	options: jiraOptions,
	run: async ({ ctx, args, options }) => {
		const { client, place } = await jiraHost(ctx, options);
		const issue = await client.forkTasks.agentIssue.query({
			...place,
			issue: args.issue as string,
		});
		return {
			data: issue,
			message: `${issueLine(issue)}\n${issue.url}\n\n${issue.description}`,
		};
	},
});
