import { number } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

export default command({
	description:
		"Show or change how many agents of the automations work at the same time",
	options: {
		running: number().int().min(1).max(10).desc("Most agents together"),
		perProject: number()
			.int()
			.min(1)
			.max(10)
			.desc("Most agents in the same project"),
		...localOption,
	},
	run: async ({ ctx, options }) => {
		const client = await resolveHostClient(ctx, {});
		const { maxRunning, maxPerProject } =
			await client.forkTasks.automationSettings.query();
		const limits = {
			maxRunning: options.running ?? maxRunning,
			maxPerProject: options.perProject ?? maxPerProject,
		};
		if (options.running || options.perProject)
			await client.forkTasks.automationSaveSettings.mutate(limits);
		return {
			data: limits,
			message: `${limits.maxRunning} together, ${limits.maxPerProject} in the same project.`,
		};
	},
});
