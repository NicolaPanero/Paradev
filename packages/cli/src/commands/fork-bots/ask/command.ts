import { string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { botHome, botOptions } from "../shared";

export default command({
	description:
		"Ask the user a question; the bot wakes up when the answer comes",
	options: {
		question: string().required().desc("One clear question"),
		option: string()
			.variadic()
			.desc("A short answer to choose from. Repeatable, at most 4"),
		...botOptions,
	},
	run: async ({ ctx, options }) => {
		const { client, workspaceId } = await botHome(ctx, options);
		const question = await client.forkTasks.botAsk.mutate({
			workspaceId,
			question: options.question,
			options: options.option ?? [],
		});
		return {
			data: question,
			message: `Question ${question.id} sent. You get a message with the answer.`,
		};
	},
});
