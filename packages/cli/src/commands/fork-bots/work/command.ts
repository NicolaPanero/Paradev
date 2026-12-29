import { command } from "../../../lib/command";
import { botHome, botOptions } from "../shared";

export default command({
	description: "List the work that the bot gave to other agents",
	options: botOptions,
	run: async ({ ctx, options }) => {
		const { client, workspaceId } = await botHome(ctx, options);
		const work = await client.forkTasks.botOwnWork.query({ workspaceId });
		return {
			data: work,
			message:
				work
					.map((item) => `${item.id}  ${item.state}  ${item.title}`)
					.join("\n") || "No work yet.",
		};
	},
});
