import { boolean } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { issueArg, issueLine, jiraHost, jiraOptions } from "../shared";

export default command({
	description: "List the issues under a Jira issue, in their order",
	args: [issueArg],
	options: {
		full: boolean().desc("Also the descriptions"),
		...jiraOptions,
	},
	run: async ({ ctx, args, options }) => {
		const { client, place } = await jiraHost(ctx, options);
		const issues = await client.forkTasks.agentSubtasks.query({
			...place,
			issue: args.issue as string,
			full: options.full ?? undefined,
		});
		return {
			data: issues,
			message:
				issues
					.map((issue) =>
						"description" in issue
							? `${issueLine(issue)}\n${issue.description}\n`
							: issueLine(issue),
					)
					.join("\n") || "No subtasks.",
		};
	},
});
