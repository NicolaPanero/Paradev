import { command } from "../../../lib/command";
import { botArg, localOption, openBot } from "../shared";

export default command({
	description:
		"Stop a bot at once: its chat, the agents that work for it and its events",
	args: [botArg],
	options: localOption,
	run: async ({ ctx, args }) => {
		const { client, bot } = await openBot(ctx, args.bot as string);
		await client.forkTasks.botStop.mutate({ id: bot.id });
		return {
			data: { id: bot.id, stopped: true },
			message: `${bot.name} is stopped. Start it again with: paradev fork-bots resume ${bot.id}`,
		};
	},
});
