import { boolean, number, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { flowRunView, singleRunView } from "../../../lib/fork/flow-view";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { findAutomation, localOption, runLine } from "../shared";

export default command({
	description:
		"List the latest runs, with what each one waits for. The runs of a bot are in: fork-bots get",
	options: {
		automation: string().desc("Only this automation, by name or ID"),
		waiting: boolean().desc("Only the runs that wait for the user"),
		limit: number().int().min(1).max(100).default(20).desc("How many runs"),
		...localOption,
	},
	run: async ({ ctx, options }) => {
		const client = await resolveHostClient(ctx, {});
		const id = options.automation
			? (await findAutomation(client, options.automation)).id
			: undefined;
		const [flows, single] = await Promise.all([
			client.forkTasks.flowRuns.query(),
			client.forkTasks.automationAttempts.query({ id }),
		]);
		const runs = [
			...flows.filter((run) => !id || run.ruleId === id).map(flowRunView),
			...single.map(singleRunView),
		]
			.filter((run) => !options.waiting || run.waitsForUser)
			.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
			.slice(0, options.limit);
		return {
			data: runs,
			message: runs.map(runLine).join("\n") || "No runs.",
		};
	},
});
