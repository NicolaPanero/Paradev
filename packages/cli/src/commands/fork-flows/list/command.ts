import { command } from "../../../lib/command";
import { automationSummary } from "../../../lib/fork/flow-view";
import { readHostLists } from "../../../lib/fork/host-lists";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { automationLine, localOption } from "../shared";

export default command({
	description: "List the flows, schedules and other automations",
	options: localOption,
	run: async ({ ctx }) => {
		const client = await resolveHostClient(ctx, {});
		const [rules, lists] = await Promise.all([
			client.forkTasks.automationList.query({}),
			readHostLists(client),
		]);
		const now = Date.now();
		const automations = rules.map((rule) =>
			automationSummary(rule, lists, now),
		);
		return {
			data: automations,
			message: automations.map(automationLine).join("\n") || "No automations.",
		};
	},
});
