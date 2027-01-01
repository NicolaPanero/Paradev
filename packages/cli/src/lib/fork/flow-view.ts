import {
	FORK_FLOW_PROMPTS,
	type ForkFlowAgent,
	type ForkFlowDraft,
	type ForkFlowRunView,
	forkDraftOfRule,
	forkFlowPreset,
	forkFlowUsesTicket,
	forkNextScheduledTimes,
} from "@superset/shared/fork-integrations";
import { formatISO } from "date-fns";
import type { HostServiceClient } from "../host-target";
import type { AccountLabels } from "./agent-choice";
import { modeOf, triggerOf } from "./flow-options";
import { accountName, type HostLists } from "./host-lists";
import { durationWords, scheduleWords } from "./schedule-words";

type Tasks = HostServiceClient["forkTasks"];
export type SavedAutomation = Awaited<
	ReturnType<Tasks["automationList"]["query"]>
>[number];
export type SavedRun = Awaited<
	ReturnType<Tasks["automationAttempts"]["query"]>
>[number];

const NEXT_RUNS = 5;

const own = (text: string, standard: string) =>
	text.trim() === standard ? undefined : text;

export function agentView(
	{ agents }: Pick<HostLists, "agents">,
	accounts: AccountLabels,
	{
		agent,
		accountSelection,
		surface: _,
		...launch
	}: ForkFlowAgent & Partial<Pick<ForkFlowDraft["agent"], "surface">>,
) {
	return {
		agent: agents.find((item) => item.id === agent)?.label ?? agent,
		...launch,
		...(accountSelection
			? { account: accounts.get(accountSelection) ?? "account that is gone" }
			: {}),
	};
}

export interface AutomationSummary {
	id: string;
	name: string;
	on: boolean;
	pausedBecause?: string;
	trigger: string;
	when?: string[];
	timezone?: string;
	nextRuns?: string[];
	bot?: string;
	mode?: string;
	project?: string;
	queued: number;
	running: number;
	waitForUser: number;
}

/** What starts an automation, what it does, and how it goes. */
export function automationSummary(
	rule: SavedAutomation,
	lists: HostLists,
	now: number,
): AutomationSummary {
	const draft = forkDraftOfRule(rule);
	const { schedule, steps, botId } = draft;
	const bot = lists.bots.find((item) => item.id === botId);
	return {
		id: rule.id,
		name: rule.name,
		on: rule.enabled,
		pausedBecause: rule.options?.pausedReason ?? undefined,
		trigger: triggerOf(draft.kind),
		...(draft.kind === "schedule"
			? {
					when: schedule.entries.map(scheduleWords),
					timezone: schedule.timeZone,
					nextRuns: rule.enabled
						? forkNextScheduledTimes(schedule, now, NEXT_RUNS).map(
								({ date, time }) => `${date} ${time}`,
							)
						: [],
				}
			: {}),
		...(botId
			? { bot: bot?.name ?? "deleted bot" }
			: {
					mode: steps
						? modeOf(forkFlowPreset(steps, steps.ticket !== "off"))
						: "once",
				}),
		project: lists.projects.find((item) => item.id === rule.projectId)?.name,
		queued: rule.queued,
		running: rule.running + (rule.flows?.working ?? 0),
		waitForUser:
			rule.attention +
			(rule.flows
				? rule.flows.waiting + rule.flows.stopped + rule.flows.ready
				: 0),
	};
}

/** Every setting of an automation, with the names that the options take. */
export function automationDetails(
	rule: SavedAutomation,
	lists: HostLists,
	accounts: AccountLabels,
	now: number,
) {
	const draft = forkDraftOfRule(rule);
	const agent = (chosen: ForkFlowAgent | null | undefined) =>
		chosen ? agentView(lists, accounts, chosen) : "main agent";
	const { kind, steps, ticket, sentry, jiraStart, botId } = draft;
	const account = lists.connections.find(
		(item) => item.id === rule.connectionId,
	);
	return {
		...automationSummary(rule, lists, now),
		projectId: rule.projectId,
		connection:
			kind === "jira" || kind === "sentry"
				? account && accountName(account)
				: undefined,
		...(kind === "jira"
			? { jql: draft.jql, again: draft.refire === "status_change" }
			: {}),
		...(kind === "sentry"
			? {
					sentryProjects: sentry.projects,
					sentryEnvironments: sentry.environments,
					sentryQuery: sentry.query,
				}
			: {}),
		...(kind === "schedule"
			? { late: durationWords(draft.catchupMinutes) }
			: {}),
		prompt: draft.prompt,
		...(botId
			? {}
			: {
					agent: agent(draft.agent),
					check: draft.checkCommand || undefined,
					tag: draft.tags ?? "default",
					launchTries: draft.retryLimit,
				}),
		...(kind === "pr_comments" || kind === "ci_failure"
			? { pullRequestLimit: draft.targetLimit ?? 0 }
			: {}),
		...(kind === "jira" || ticket
			? {
					jiraStatus:
						jiraStart === "inherit"
							? "default"
							: jiraStart === "keep"
								? "keep"
								: jiraStart.statusName,
				}
			: {}),
		...(steps && !botId
			? {
					steps,
					implementAgent: agent(draft.implementAgent),
					reviewAgent: agent(draft.reviewAgent),
					implementPrompt: own(
						draft.implementPrompt,
						FORK_FLOW_PROMPTS.implement,
					),
					reviewPrompt: own(draft.reviewPrompt, FORK_FLOW_PROMPTS.review),
					checkTries: draft.checkTries,
					ticket:
						forkFlowUsesTicket(draft) && ticket
							? {
									project: ticket.projectKey,
									type: ticket.issueTypeName ?? ticket.issueTypeId,
								}
							: undefined,
					language: rule.options?.flow?.language ?? "default",
					targetBranch: draft.targetBranch || "default",
					draft: draft.draftPullRequest,
				}
			: {}),
	};
}

const RUN_ACTIONS: Record<string, string[]> = {
	queued: ["cancel"],
	running: ["release"],
	waiting_input: ["release"],
	verifying: ["release"],
	agent_done: ["verified", "retry"],
	unknown: ["verified", "retry"],
	failed: ["retry"],
	cancelled: ["retry"],
	skipped: ["retry"],
};
const RUN_WAITS = ["failed", "unknown", "waiting_input", "agent_done"];

export function flowRunView(run: ForkFlowRunView) {
	return {
		id: run.id,
		kind: "flow" as const,
		automation: run.ruleName,
		title: run.title,
		url: run.url,
		state: run.state,
		step: run.step,
		reason: run.reason ?? undefined,
		detail: run.detail ?? undefined,
		waitsForUser: ["waiting", "stopped", "ready"].includes(run.state),
		// The user merges in the app, where the changes are in view.
		actions: run.actions.filter((action) => action !== "merge"),
		reports: run.texts,
		ticket: run.ticket?.url,
		proposedTicket: run.draft ?? undefined,
		pullRequest: run.pullRequest?.url,
		workspaceId: run.workspaceId ?? undefined,
		terminalId: run.terminalId ?? undefined,
		updatedAt: formatISO(run.updatedAt),
	};
}

export function singleRunView(run: SavedRun) {
	return {
		id: run.id,
		kind: "single run" as const,
		automation: run.ruleName,
		title: run.title,
		url: run.url,
		state: run.state,
		detail: run.error ?? undefined,
		waitsForUser: RUN_WAITS.includes(run.state),
		actions: RUN_ACTIONS[run.state] ?? [],
		workspaceId: run.workspaceId ?? undefined,
		terminalId: run.terminalId ?? undefined,
		updatedAt: formatISO(run.updatedAt),
	};
}
export type RunView =
	| ReturnType<typeof flowRunView>
	| ReturnType<typeof singleRunView>;
