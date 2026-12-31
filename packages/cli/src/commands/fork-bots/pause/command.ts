import { command } from "../../../lib/command";
import { botArg, localOption, openBot } from "../shared";

export default command({
	description:
		"Pause a bot: its events wait. The work that already started goes on",
	args: [botArg],
	options: localOption,
	run: async ({ ctx, args }) => {
		const { client, bot } = await openBot(ctx, args.bot as string);
		await client.forkTasks.botPause.mutate({ id: bot.id, paused: true });
		return {
			data: { id: bot.id, paused: true },
			message: `${bot.name} is paused.`,
		};
	},
});
