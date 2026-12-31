import { command } from "../../../lib/command";
import { botSettingOptions, botSettings } from "../../../lib/fork/bot-options";
import { readHostLists } from "../../../lib/fork/host-lists";
import { botArg, openBot, showBot } from "../shared";

export default command({
	description:
		"Change a bot. What the options leave out stays as it is. New permissions, projects or agents stop its current work",
	args: [botArg],
	options: botSettingOptions,
	run: async ({ ctx, args, options }) => {
		const { client, bot } = await openBot(ctx, args.bot as string);
		const lists = await readHostLists(client);
		await client.forkTasks.botUpdate.mutate({
			id: bot.id,
			...(await botSettings(client, lists, options, bot)),
		});
		const saved = await showBot(client, lists, bot.id);
		return { data: saved, message: `${saved.name} is saved.` };
	},
});
