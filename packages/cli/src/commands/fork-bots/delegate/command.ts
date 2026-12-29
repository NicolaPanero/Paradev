import { string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { botHome, botOptions, promptOptions, readPrompt } from "../shared";

export default command({
	description:
		"Give work to another agent, in a new workspace of a project; the bot wakes up when it ends",
	options: {
		project: string().required().desc("Project ID, one of the bot's projects"),
		title: string().required().desc("Short title of the work"),
		...promptOptions,
		branch: string().desc("Branch to work on (default: a new one)"),
		...botOptions,
	},
	run: async ({ ctx, options }) => {
		const prompt = readPrompt(options);
		const { client, workspaceId } = await botHome(ctx, options);
		const work = await client.forkTasks.botDelegate.mutate({
			workspaceId,
			projectId: options.project,
			title: options.title,
			prompt,
			branch: options.branch ?? undefined,
		});
		return {
			data: work,
			message: `Work ${work?.id} started. You get a message when it ends.`,
		};
	},
});
