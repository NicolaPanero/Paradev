import { CLIError, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import {
	issueArg,
	issueLine,
	jiraHost,
	jiraOptions,
	readText,
} from "../shared";

export default command({
	description: "Change the title or the description of a Jira issue",
	args: [issueArg],
	options: {
		title: string().desc("New title"),
		description: string().desc(
			"New description, in Markdown. It replaces the old one",
		),
		descriptionFile: string().desc("File with the description, or - for stdin"),
		...jiraOptions,
	},
	run: async ({ ctx, args, options }) => {
		const title = options.title ?? undefined;
		const description = readText(options.description, options.descriptionFile);
		if (title === undefined && description === undefined)
			throw new CLIError("No change", "Pass --title or --description");
		const { client, place } = await jiraHost(ctx, options);
		const issue = await client.forkTasks.agentUpdate.mutate({
			...place,
			issue: args.issue as string,
			title,
			description,
		});
		return { data: issue, message: issueLine(issue) };
	},
});
