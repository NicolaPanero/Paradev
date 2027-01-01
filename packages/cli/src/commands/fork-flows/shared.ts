import { boolean, positional } from "@superset/cli-framework";
import { readAccountLabels } from "../../lib/fork/agent-choice";
import {
	type AutomationSummary,
	automationDetails,
	type RunView,
} from "../../lib/fork/flow-view";
import type { HostLists } from "../../lib/fork/host-lists";
import { pick } from "../../lib/fork/pick";
import type { HostServiceClient } from "../../lib/host-target";

export const automationArg = positional("automation")
	.required()
	.desc("Automation, by name or ID");
export const runArg = positional("run")
	.required()
	.desc("Run ID (see: fork-flows runs)");
export const localOption = {
	local: boolean().desc("The automation is on this machine (always the case)"),
};

export async function findAutomation(
	client: HostServiceClient,
	wanted: string,
) {
	const rules = await client.forkTasks.automationList.query({});
	return pick(rules, wanted, "automation", (rule) => [rule.name]);
}

/** The saved automation, as every command that changes one prints it. */
export async function showAutomation(
	client: HostServiceClient,
	lists: HostLists,
	id: string,
) {
	const [rule, accounts] = await Promise.all([
		findAutomation(client, id),
		readAccountLabels(client),
	]);
	return automationDetails(rule, lists, accounts, Date.now());
}

export const automationLine = (automation: AutomationSummary) =>
	[
		automation.id,
		automation.on ? "on " : "off",
		automation.name,
		automation.when?.join(" + ") ?? automation.trigger,
		automation.bot ? `bot ${automation.bot}` : automation.mode,
	].join("  ");

export const runLine = (run: RunView) =>
	[
		run.id,
		"step" in run ? `${run.state} at ${run.step}` : run.state,
		run.title,
		...(run.waitsForUser ? [`waits for: ${run.actions.join(", ")}`] : []),
	].join("  ");
