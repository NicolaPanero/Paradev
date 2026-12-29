import { CLIError, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import {
	fieldOption,
	issueArg,
	jiraHost,
	jiraOptions,
	readFields,
} from "../shared";

export default command({
	description: "Change the status of a Jira issue",
	args: [issueArg],
	options: {
		to: string().desc("Status or move, by name or ID (see: transitions)"),
		step: string()
			.enum("progress", "review")
			.desc("The status that the settings give to started or finished work"),
		...fieldOption,
		...jiraOptions,
	},
	run: async ({ ctx, args, options }) => {
		const { to, step } = options;
		if (!to === !step)
			throw new CLIError("No status", "Pass --to or --step, not both");
		const { client, place } = await jiraHost(ctx, options);
		const target = { ...place, issue: args.issue as string };
		const result = step
			? await client.forkTasks.agentStep.mutate({ ...target, step })
			: await client.forkTasks.agentMove.mutate({
					...target,
					to: to as string,
					fields: readFields(options.field),
				});
		return {
			data: result,
			message:
				result.outcome === "moved"
					? `${result.key} is now ${result.status}.`
					: `${result.key} did not change: ${[result.outcome, result.status].filter(Boolean).join(", ")}.`,
		};
	},
});
