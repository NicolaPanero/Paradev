import { CLIError, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { readText } from "../../../lib/fork/read-text";
import { botArg, localOption, openBot } from "../shared";

export default command({
	description: "Read what a bot wrote down to remember, or replace it",
	args: [botArg],
	options: {
		file: string().desc("File with the whole new memory, or - for stdin"),
		revision: string().desc(
			"Revision that you read, so that newer notes of the bot are not lost",
		),
		...localOption,
	},
	run: async ({ ctx, args, options }) => {
		const { client, bot } = await openBot(ctx, args.bot as string);
		const text = readText(undefined, options.file);
		if (text !== undefined) {
			if (!options.revision)
				throw new CLIError(
					"No revision",
					"Read the memory first, then pass its --revision",
				);
			await client.forkTasks.botSaveMemory.mutate({
				id: bot.id,
				text,
				revision: options.revision,
			});
		}
		const memory = await client.forkTasks.botMemory.query({ id: bot.id });
		return {
			data: memory,
			message: memory?.text || `${bot.name} has no memory yet.`,
		};
	},
});
