import { forkDraftOfRule } from "@superset/shared/fork-integrations";
import { command } from "../../../lib/command";
import {
	applyFlowOptions,
	flowOptions,
	flowRequest,
	readLanguage,
} from "../../../lib/fork/flow-options";
import { readHostLists } from "../../../lib/fork/host-lists";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import {
	automationArg,
	automationLine,
	findAutomation,
	showAutomation,
} from "../shared";

export default command({
	description:
		"Change an automation. What the options leave out stays as it is",
	args: [automationArg],
	options: flowOptions,
	run: async ({ ctx, args, options }) => {
		const client = await resolveHostClient(ctx, {});
		const [rule, lists] = await Promise.all([
			findAutomation(client, args.automation as string),
			readHostLists(client),
		]);
		const draft = await applyFlowOptions(
			client,
			lists,
			forkDraftOfRule(rule),
			options,
		);
		await client.forkTasks.automationUpdate.mutate({
			id: rule.id,
			...(await flowRequest(
				client,
				lists,
				draft,
				readLanguage(options.language, rule.options?.flow?.language ?? null),
			)),
		});
		const automation = await showAutomation(client, lists, rule.id);
		return { data: automation, message: automationLine(automation) };
	},
});
