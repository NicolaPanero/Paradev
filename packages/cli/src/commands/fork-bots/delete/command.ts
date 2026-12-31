import { command } from "../../../lib/command";
import { botArg, localOption, openBot } from "../shared";

export default command({
	description:
		"Delete a bot and stop its work. Its automations pause until they get another bot",
	args: [botArg],
	options: localOption,
	run: async ({ ctx, args }) => {
		const { client, bot } = await openBot(ctx, args.bot as string);
		await client.forkTasks.botDelete.mutate({ id: bot.id });
		return {
			data: { id: bot.id, deleted: true },
			message: `${bot.name} is deleted.`,
		};
	},
});
