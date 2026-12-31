import { command } from "../../../lib/command";
import { readHostLists } from "../../../lib/fork/host-lists";
import { botArg, localOption, openBot, showBot } from "../shared";

export default command({
	description:
		"Show a bot: settings, questions, work, automations and latest events",
	args: [botArg],
	options: localOption,
	run: async ({ ctx, args }) => {
		const { client, bot } = await openBot(ctx, args.bot as string);
		return { data: await showBot(client, await readHostLists(client), bot.id) };
	},
});
