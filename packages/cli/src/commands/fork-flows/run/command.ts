import { boolean, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { readText } from "../../../lib/fork/read-text";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { automationArg, findAutomation, localOption } from "../shared";

export default command({
	description: "Start an automation now, also when it is off",
	args: [automationArg],
	options: {
		issue: string().desc("Jira issue key, for a jira trigger"),
		error: string().desc("Sentry error, by ID or link, for a sentry trigger"),
		title: string().desc("What this run is about, for a manual trigger"),
		details: string().desc("More about it, for a manual trigger"),
		detailsFile: string().desc("File with the details, or - for stdin"),
		dryRun: boolean().desc("Only show the prompt that the agent would get"),
		...localOption,
	},
	run: async ({ ctx, args, options }) => {
		const client = await resolveHostClient(ctx, {});
		const { id, name } = await findAutomation(
			client,
			args.automation as string,
		);
		const result = await client.forkTasks.automationRunNow.mutate({
			id,
			taskKey: options.issue,
			reference: options.error,
			title: options.title,
			details: readText(options.details, options.detailsFile),
			dryRun: options.dryRun ?? false,
		});
		if (result.dryRun)
			return {
				data: { title: result.title, prompt: result.prompt },
				message: result.prompt,
			};
		return {
			data: { run: result.attemptId },
			message: `${name} started: run ${result.attemptId}.`,
		};
	},
});
