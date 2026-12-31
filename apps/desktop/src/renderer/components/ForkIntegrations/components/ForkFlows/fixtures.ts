import {
	FORK_FLOW_PRESETS,
	FORK_INTEGRATIONS_VERSION,
	FORK_JIRA_KEEP,
	FORK_SENTRY_DEFAULT_SEARCH,
	type ForkBot,
	type ForkFlowRunView,
} from "@superset/shared/fork-integrations";
import { QueryClient } from "@tanstack/react-query";
import { V2_AGENT_CONFIGS_QUERY_KEY } from "renderer/hooks/useAgentConfigs";
import type { ForkListedRule } from "./types";

type Options = NonNullable<ForkListedRule["options"]>;

const options: Options = {
	ruleId: "triage",
	sourceKind: "jira",
	sourceConfig: {},
	refire: "never",
	verifyCommand: null,
	retryLimit: 3,
	targetLimit: null,
	pausedReason: null,
	catchupMinutes: 120,
	failures: 0,
	botId: null,
	flow: null,
};

export const rule: ForkListedRule = {
	id: "triage",
	scope: "org",
	connectionId: "jira",
	projectId: "portal",
	name: "Support triage",
	jql: 'project = APP AND status = "To Do"',
	agent: "claude",
	prompt: "Analyse the issue.",
	enabled: true,
	initialized: true,
	checkedAt: null,
	error: null,
	options,
	workspaceTags: ["automation"],
	jiraStart: "keep",
	queued: 3,
	running: 1,
	launch: null,
	attention: 0,
	active: 4,
	flows: null,
};

export const flowRule: ForkListedRule = {
	...rule,
	id: "errors",
	name: "Sentry · Customer portal",
	jql: "",
	connectionId: "sentry",
	jiraStart: "inherit",
	queued: 0,
	running: 0,
	active: 0,
	options: {
		...options,
		ruleId: "errors",
		sourceKind: "sentry",
		sourceConfig: {
			sentry: {
				...FORK_SENTRY_DEFAULT_SEARCH,
				projects: ["customer-portal"],
			},
		},
		flow: {
			steps: FORK_FLOW_PRESETS.approve_fix,
			ticket: null,
			implementAgent: null,
			reviewAgent: null,
			implementPrompt: null,
			reviewPrompt: null,
			checkCommand: "bun test",
			checkTries: 3,
			targetBranch: null,
			draft: false,
			language: null,
		},
	},
};

export const botRule: ForkListedRule = {
	...flowRule,
	id: "bot-errors",
	name: "New errors",
	prompt: "Handle this event as your role says.",
	options: flowRule.options && {
		...flowRule.options,
		ruleId: "bot-errors",
		flow: null,
		botId: "ada",
	},
};

export const scheduleRule: ForkListedRule = {
	...rule,
	id: "digest",
	name: "Digest",
	jql: "",
	connectionId: "",
	jiraStart: "inherit",
	prompt: "Write the digest.",
	queued: 0,
	running: 0,
	active: 0,
	options: {
		...options,
		ruleId: "digest",
		sourceKind: "schedule",
		sourceConfig: {
			days: [1, 2, 3, 4, 5],
			time: "09:00",
			timeZone: "Europe/Rome",
			entries: [
				{
					days: [1, 2, 3, 4, 5],
					times: ["09:00", "14:00"],
					repeat: null,
				},
				{
					days: [6],
					times: ["09:00"],
					repeat: {
						every: 30,
						unit: "minutes",
						from: "09:00",
						to: "12:00",
					},
				},
			],
		},
	},
};

/** A host with the given automations, runs and bots, for stories. */
export function forkAutomationStoryClient({
	rules = [rule],
	runs = [],
	bots = [],
}: {
	rules?: ForkListedRule[];
	runs?: ForkFlowRunView[];
	bots?: ForkBot[];
} = {}) {
	const client = new QueryClient();
	const base = ["fork-integrations", null];
	const target = { connectionId: "jira", projectKey: "APP" };
	const account = { isDefault: true, enabled: true, name: "Acme" };
	client.setQueryData([...base, "connections"], {
		version: FORK_INTEGRATIONS_VERSION,
		connections: [
			{ ...account, id: "jira", provider: "jira" },
			{ ...account, id: "sentry", provider: "sentry" },
		],
	});
	client.setQueryData([...base, "automations"], rules);
	client.setQueryData([...base, "flow-runs"], runs);
	client.setQueryData([...base, "bots"], bots);
	client.setQueryData(
		[...base, "sentry-projects", "sentry"],
		[
			{
				id: "1",
				slug: "customer-portal",
				name: "Customer portal",
				platform: null,
				environments: ["production"],
			},
		],
	);
	client.setQueryData([...base, "sentry-views", "sentry"], []);
	client.setQueryData(
		[...V2_AGENT_CONFIGS_QUERY_KEY, null],
		[
			{ id: "claude", label: "Claude", presetId: "claude", command: "claude" },
			{ id: "codex", label: "Codex", presetId: "codex", command: "codex" },
		],
	);
	client.setQueryData(
		[...base, "automation-attempts", undefined, undefined],
		[],
	);
	client.setQueryData([...base, "automation-attempts", undefined], []);
	client.setQueryData(
		[...base, "automation-projects"],
		[{ id: "portal", name: "Customer portal" }],
	);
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
	return client;
}
