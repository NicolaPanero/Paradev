import { positional } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { botHome, botOptions, promptOptions, readPrompt } from "../shared";

export default command({
	description: "Write again to an agent that worked for the bot",
	args: [positional("work").required().desc("Work ID")],
	options: { ...promptOptions, ...botOptions },
	run: async ({ ctx, args, options }) => {
		const prompt = readPrompt(options);
		const { client, workspaceId } = await botHome(ctx, options);
		const work = await client.forkTasks.botFollowUp.mutate({
			workspaceId,
			workId: args.work as string,
			prompt,
		});
		return {
			data: work,
			message: `Work ${work?.id} goes on. You get a message when it ends.`,
		};
	},
});
