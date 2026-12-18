import {
	FORK_INTEGRATIONS_VERSION,
	FORK_JIRA_KEEP,
} from "@superset/shared/fork-integrations";
import { QueryClient } from "@tanstack/react-query";
import type { ForkAutomationRule } from "./components/ForkAutomationRuleCard/ForkAutomationRuleCard";

export const rule: ForkAutomationRule = {
	id: "triage",
	connectionId: "jira",
	name: "Support triage",
	enabled: true,
	checkedAt: null,
	error: null,
	launch: { surface: "chat", model: "Grok" },
	jiraStart: "keep",
	running: 1,
	queued: 3,
	jql: 'project = APP AND status = "To Do"',
};

export function forkAutomationStoryClient() {
	const client = new QueryClient();
	const base = ["fork-integrations", null];
	const target = { connectionId: "jira", projectKey: "APP" };
	client.setQueryData([...base, "connections"], {
		version: FORK_INTEGRATIONS_VERSION,
	});
	client.setQueryData([...base, "automations", "jira"], [rule]);
	client.setQueryData(
		[...base, "jira-projects", "jira"],
		[{ key: "APP", name: "Customer portal" }],
	);
	client.setQueryData([...base, "jira-workflow", target], {
		link: FORK_JIRA_KEEP,
		merge: FORK_JIRA_KEEP,
		progress: null,
		review: null,
		automation: FORK_JIRA_KEEP,
	});
	client.setQueryData(
		[...base, "jira-statuses", target],
		[{ id: "14", name: "Ready for development", category: "indeterminate" }],
	);
	const attempts = [
		"APP-12 Billing address",
		"APP-13 Duplicate receipt",
		"APP-14 Export invoices",
	].map((title, i) => ({
		title,
		id: title,
		state: "queued",
		queueReason: "project",
		position: i + 1,
		ruleName: rule.name,
		updatedAt: 1700000000000,
	}));
	for (const id of [undefined, rule.id]) {
		client.setQueryData(
			[...base, "automation-attempts", id, "jira", undefined],
			[
				{
					id: "running",
					title: "APP-11 Invoice status",
					ruleName: rule.name,
					state: "running",
					updatedAt: 1700000000000,
				},
				...attempts,
			],
		);
		client.setQueryData(
			[...base, "automation-attempts", id, "jira", "queued"],
			attempts,
		);
	}
	return client;
}
