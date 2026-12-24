import { positional } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { botHome, botOptions } from "../shared";

export default command({
	description: "Close a question that the user does not need to answer",
	args: [positional("question").required().desc("Question ID")],
	options: botOptions,
	run: async ({ ctx, args, options }) => {
		const { client, workspaceId } = await botHome(ctx, options);
		const data = await client.forkTasks.botCloseQuestion.mutate({
			workspaceId,
			questionId: args.question as string,
		});
		return { data, message: "Question closed." };
	},
});
