import { command } from "../../../lib/command";
import { issueArg, jiraHost, jiraOptions } from "../shared";

export default command({
	description: "List the statuses that a Jira issue can move to",
	args: [issueArg],
	options: jiraOptions,
	run: async ({ ctx, args, options }) => {
		const { client, place } = await jiraHost(ctx, options);
		const moves = await client.forkTasks.agentTransitions.query({
			...place,
			issue: args.issue as string,
		});
		return {
			data: moves,
			message:
				moves
					.map(({ status, name, needs }) =>
						needs.length
							? `${status ?? name}  needs ${needs.join("; ")}`
							: (status ?? name),
					)
					.join("\n") || "No moves.",
		};
	},
});
