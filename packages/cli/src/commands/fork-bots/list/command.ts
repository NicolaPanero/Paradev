import { command } from "../../../lib/command";
import { botSummary } from "../../../lib/fork/bot-view";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

export default command({
	description: "List the bots of this computer and what they do now",
	options: localOption,
	run: async ({ ctx }) => {
		const client = await resolveHostClient(ctx, {});
		const bots = (await client.forkTasks.botList.query()).map(botSummary);
		return {
			data: bots,
			message:
				bots
					.map((bot) =>
						[
							bot.id,
							bot.name,
							bot.state,
							...(bot.waitsForUser ? ["waits for the user"] : []),
						].join("  "),
					)
					.join("\n") || "No bots.",
		};
	},
});
