import { command } from "../../../lib/command";
import { botArg, localOption, openBot } from "../shared";

export default command({
	description: "Give a bot a new chat at its next event. Its memory stays",
	args: [botArg],
	options: localOption,
	run: async ({ ctx, args }) => {
		const { client, bot } = await openBot(ctx, args.bot as string);
		await client.forkTasks.botNewChat.mutate({ id: bot.id });
		return {
			data: { id: bot.id, freshChat: true },
			message: `${bot.name} starts a new chat at its next event.`,
		};
	},
});
