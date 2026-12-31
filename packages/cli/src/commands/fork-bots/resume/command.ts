import { string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { botArg, localOption, openBot } from "../shared";

export default command({
	description: "Let a paused or stopped bot work again",
	args: [botArg],
	options: {
		backlog: string()
			.enum("run", "skip")
			.default("run")
			.desc("What to do with the events that waited"),
		...localOption,
	},
	run: async ({ ctx, args, options }) => {
		const { client, bot } = await openBot(ctx, args.bot as string);
		await client.forkTasks.botPause.mutate({
			id: bot.id,
			paused: false,
			backlog: options.backlog,
		});
		return {
			data: { id: bot.id, paused: false },
			message: `${bot.name} works again.`,
		};
	},
});
