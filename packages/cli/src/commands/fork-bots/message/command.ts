import { command } from "../../../lib/command";
import {
	botArg,
	localOption,
	openBot,
	promptOptions,
	readPrompt,
} from "../shared";

export default command({
	description:
		"Write to a bot. It gets the message at once, also when paused. A stopped bot gets it when it starts again",
	args: [botArg],
	options: { ...promptOptions, ...localOption },
	run: async ({ ctx, args, options }) => {
		const text = readPrompt(options);
		const { client, bot } = await openBot(ctx, args.bot as string);
		await client.forkTasks.botMessage.mutate({ id: bot.id, text });
		return {
			data: { id: bot.id, sent: true, stopped: bot.stopped ?? false },
			message: bot.stopped
				? `${bot.name} is stopped. It gets the message after: paradev fork-bots resume ${bot.id}`
				: `${bot.name} got the message.`,
		};
	},
});
