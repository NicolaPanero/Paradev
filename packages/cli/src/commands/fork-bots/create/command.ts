import { command } from "../../../lib/command";
import { botSettingOptions, botSettings } from "../../../lib/fork/bot-options";
import { readHostLists } from "../../../lib/fork/host-lists";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { showBot } from "../shared";

export default command({
	description:
		"Create a bot. An automation wakes it: fork-flows create --bot NAME",
	options: botSettingOptions,
	run: async ({ ctx, options }) => {
		const client = await resolveHostClient(ctx, {});
		const lists = await readHostLists(client);
		const { id } = await client.forkTasks.botCreate.mutate(
			await botSettings(client, lists, options),
		);
		const bot = await showBot(client, lists, id);
		return {
			data: bot,
			message: [`${bot.name} is ready: ${id}.`, ...(bot.userMustDo ?? [])].join(
				"\n",
			),
		};
	},
});
