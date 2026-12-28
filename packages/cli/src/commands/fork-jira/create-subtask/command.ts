import { string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import {
	fieldOption,
	issueArg,
	jiraHost,
	jiraOptions,
	readFields,
	readText,
} from "../shared";

export default command({
	description: "Create an issue under a Jira issue",
	args: [issueArg],
	options: {
		title: string().required().desc("Title of the new issue"),
		description: string().desc("Description, in Markdown"),
		descriptionFile: string().desc("File with the description, or - for stdin"),
		type: string().desc("Issue type, when Jira has more than one"),
		...fieldOption,
		...jiraOptions,
	},
	run: async ({ ctx, args, options }) => {
		const { client, place } = await jiraHost(ctx, options);
		const issue = await client.forkTasks.agentCreateSubtask.mutate({
			...place,
			issue: args.issue as string,
			title: options.title,
			description: readText(options.description, options.descriptionFile),
			type: options.type ?? undefined,
			fields: readFields(options.field),
		});
		return { data: issue, message: `${issue.key} created: ${issue.url}` };
	},
});
