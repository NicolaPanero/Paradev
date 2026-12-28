import { number, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { issueLine, jiraHost, jiraOptions } from "../shared";

export default command({
	description: "Find Jira issues with a JQL query",
	options: {
		jql: string().required().desc("JQL query"),
		limit: number().int().min(1).max(50).default(20).desc("How many issues"),
		...jiraOptions,
	},
	run: async ({ ctx, options }) => {
		const { client, place } = await jiraHost(ctx, options);
		const result = await client.forkTasks.agentSearch.query({
			...place,
			jql: options.jql,
			limit: options.limit,
		});
		return {
			data: result,
			message: result.issues.length
				? [
						...result.issues.map(issueLine),
						...(result.more ? ["More issues match this query."] : []),
					].join("\n")
				: "No issues.",
		};
	},
});
