import {
	FORK_BOT_PROMPT,
	FORK_RUN_TEMPLATES,
	type ForkAutomationSourceKind,
} from "./fork-automation-templates";
import type { ForkBot } from "./fork-bots";
import {
	FORK_FLOW_CHECK_TRIES,
	FORK_FLOW_PRESETS,
	FORK_FLOW_PROMPTS,
	type ForkFlowAgent,
	type ForkFlowConfig,
	type ForkFlowPreset,
	type ForkFlowSteps,
	type ForkFlowTicketTarget,
	type ForkSentrySearch,
} from "./fork-flows";
import type { ForkConnection, ForkJiraStart } from "./fork-integrations";
import { forkQueryProject } from "./fork-query-project";
import {
	type ForkSchedule,
	type ForkScheduleConfig,
	type ForkScheduleGap,
	forkScheduleConfig,
	forkScheduleGap,
	forkScheduleOf,
} from "./fork-schedule";
import { FORK_SENTRY_DEFAULT_SEARCH } from "./fork-sentry";

export interface ForkAutomationAgent extends ForkFlowAgent {
	surface: "terminal" | "chat";
}

/** What the host stores about an automation, as far as a change needs it. */
export interface ForkSavedAutomation {
	connectionId: string;
	projectId: string;
	name: string;
	jql: string;
	agent: string;
	prompt: string;
	launch: {
		surface: string;
		model: string | null;
		effort: string | null;
		ultracode: boolean | null;
		accountSelection: string | null;
	} | null;
	options: {
		sourceKind: ForkAutomationSourceKind;
		sourceConfig: Record<string, unknown>;
		flow: ForkFlowConfig | null;
		botId: string | null;
		refire: "never" | "status_change";
		catchupMinutes: number;
		verifyCommand: string | null;
		retryLimit: number;
		targetLimit: number | null;
	} | null;
	workspaceTags: string[] | null;
	jiraStart: ForkJiraStart;
}

/** What the host needs to create or change an automation. */
export interface ForkAutomationRequest {
	connectionId: string;
	projectId: string;
	name: string;
	jql: string;
	agent: string;
	launch: ForkAutomationLaunch | undefined;
	prompt: string;
	options: {
		sourceKind: ForkAutomationSourceKind;
		flow: ForkFlowConfig | null;
		botId: string | null;
		schedule?: ForkScheduleConfig;
		sentry?: ForkSentrySearch;
		jiraStart?: ForkJiraStart;
		workspaceTags: string[] | null;
		refire: "never" | "status_change";
		catchupMinutes: number;
		verifyCommand: string | null;
		retryLimit: number;
		targetLimit: number | null;
	};
}
type ForkAutomationLaunch = Omit<ForkAutomationAgent, "agent">;

/** The events that can start a flow. The others start a single run. */
export const FORK_FLOW_STARTS: readonly ForkAutomationSourceKind[] = [
	"sentry",
	"jira",
	"manual",
];

/** Everything the form can change, for a flow and for a single run. */
export interface ForkFlowDraft {
	kind: ForkAutomationSourceKind;
	connectionId: string;
	jql: string;
	sentry: ForkSentrySearch;
	projectId: string;
	/** Null for an automation that makes a single run. */
	steps: ForkFlowSteps | null;
	/** The bot that gets the events, "" until the user chooses it, null for none. */
	botId: string | null;
	ticket: ForkFlowTicketTarget | null;
	/** Empty until the user names it. */
	name: string;
	/** Without an agent until the user, or the default, chooses one. */
	agent: ForkAutomationAgent;
	implementAgent: ForkFlowAgent | null;
	/** Undefined until the user chooses: the form then proposes another agent. */
	reviewAgent: ForkFlowAgent | null | undefined;
	prompt: string;
	implementPrompt: string;
	reviewPrompt: string;
	checkCommand: string;
	checkTries: number;
	targetBranch: string;
	draftPullRequest: boolean;
	tags: string[] | null;
	jiraStart: ForkJiraStart;
	refire: "never" | "status_change";
	retryLimit: number;
	targetLimit: number | null;
	catchupMinutes: number;
	schedule: ForkSchedule;
}

export function forkFlowSteps(
	preset: ForkFlowPreset,
	hasTicket: boolean,
): ForkFlowSteps {
	return {
		...FORK_FLOW_PRESETS[preset],
		...(hasTicket ? {} : { ticket: "off" as const }),
	};
}

type Shape = Pick<ForkFlowDraft, "steps" | "botId">;

/** What the form proposes for a flow, for a single run, or for a bot. */
function standard({
	kind,
	steps,
	botId,
}: Shape & Pick<ForkFlowDraft, "kind">): Pick<
	ForkFlowDraft,
	"prompt" | "jiraStart" | "retryLimit" | "targetLimit"
> {
	const template = FORK_RUN_TEMPLATES[kind];
	const flow = steps !== null && botId === null;
	return {
		...template,
		...(flow ? { prompt: FORK_FLOW_PROMPTS.analyze } : {}),
		...(botId === null ? {} : { prompt: FORK_BOT_PROMPT, targetLimit: null }),
		// The proposed instructions of a single run only read the issue.
		jiraStart: flow || kind !== "jira" ? "inherit" : "keep",
	};
}

/** Changes how the draft works, with the proposals that the user did not touch. */
function reshape(draft: ForkFlowDraft, shape: Partial<Shape>): ForkFlowDraft {
	const next = { ...draft, ...shape };
	const before = standard(draft);
	const after = standard(next);
	return {
		...next,
		prompt: draft.prompt === before.prompt ? after.prompt : draft.prompt,
		jiraStart:
			draft.jiraStart === before.jiraStart ? after.jiraStart : draft.jiraStart,
		targetLimit:
			draft.targetLimit === before.targetLimit
				? after.targetLimit
				: draft.targetLimit,
	};
}

/** Changes the steps, or turns the flow into a single run and back. */
export function forkWithSteps(
	draft: ForkFlowDraft,
	steps: ForkFlowSteps | null,
): ForkFlowDraft {
	return reshape(draft, { steps });
}

/** Gives the events to a bot, or to a new agent each time. */
export function forkWithBot(
	draft: ForkFlowDraft,
	botId: string | null,
): ForkFlowDraft {
	return reshape(draft, { botId });
}

export function forkNewDraft(
	kind: ForkAutomationSourceKind,
	{ hasJira, ...fields }: Partial<ForkFlowDraft> & { hasJira: boolean },
): ForkFlowDraft {
	const { botId = null } = fields;
	const steps = FORK_FLOW_STARTS.includes(kind)
		? forkFlowSteps("approve_fix", hasJira && kind !== "jira")
		: null;
	return {
		connectionId: "",
		jql: "",
		sentry: FORK_SENTRY_DEFAULT_SEARCH,
		projectId: "",
		steps,
		ticket: null,
		name: "",
		agent: { agent: "", surface: "chat" },
		implementAgent: null,
		reviewAgent: undefined,
		implementPrompt: FORK_FLOW_PROMPTS.implement,
		reviewPrompt: FORK_FLOW_PROMPTS.review,
		checkCommand: "",
		checkTries: FORK_FLOW_CHECK_TRIES,
		targetBranch: "",
		draftPullRequest: false,
		tags: null,
		refire: "never",
		catchupMinutes: 120,
		schedule: forkScheduleOf({}),
		...standard({ kind, steps, botId }),
		...fields,
		botId,
		kind,
	};
}

export function forkDraftOfRule(rule: ForkSavedAutomation): ForkFlowDraft {
	const { options, launch } = rule;
	const kind = options?.sourceKind ?? "jira";
	const flow = options?.flow ?? null;
	const source = (options?.sourceConfig ?? {}) as Partial<
		Pick<ForkFlowDraft, "sentry">
	>;
	const botId = options?.botId ?? null;
	const known = forkNewDraft(kind, { hasJira: false });
	return {
		...known,
		connectionId: rule.connectionId,
		jql: rule.jql,
		sentry: source.sentry ?? known.sentry,
		projectId: rule.projectId,
		// A bot leaves the steps as proposed, for a user who goes back to an agent.
		steps: botId ? known.steps : (flow?.steps ?? null),
		botId,
		ticket: flow?.ticket ?? null,
		name: rule.name,
		agent: {
			agent: rule.agent,
			surface: launch?.surface === "terminal" ? "terminal" : "chat",
			model: launch?.model ?? undefined,
			effort: launch?.effort ?? undefined,
			ultracode: launch?.ultracode ?? undefined,
			accountSelection: launch?.accountSelection ?? undefined,
		},
		implementAgent: flow?.implementAgent ?? null,
		reviewAgent: flow ? flow.reviewAgent : undefined,
		prompt: rule.prompt,
		implementPrompt: flow?.implementPrompt ?? known.implementPrompt,
		reviewPrompt: flow?.reviewPrompt ?? known.reviewPrompt,
		checkCommand: (flow ? flow.checkCommand : options?.verifyCommand) ?? "",
		checkTries: flow?.checkTries ?? known.checkTries,
		targetBranch: flow?.targetBranch ?? "",
		draftPullRequest: flow?.draft ?? false,
		tags: rule.workspaceTags,
		jiraStart: rule.jiraStart,
		refire: options?.refire ?? "never",
		retryLimit: options?.retryLimit ?? 3,
		targetLimit: options?.targetLimit ?? null,
		catchupMinutes: options?.catchupMinutes ?? known.catchupMinutes,
		schedule: forkScheduleOf(source),
	};
}

/** The pull requests of one repository, unlike the other events. */
export function forkNeedsProject(kind: ForkAutomationSourceKind): boolean {
	return kind === "pr_comments" || kind === "ci_failure";
}

/** The draft with a proposal for everything that the user did not choose. */
export function forkFilledDraft(
	saved: ForkFlowDraft,
	{
		bots,
		accounts,
		projects,
		agents,
		preferred,
	}: {
		bots: ForkBot[];
		accounts: Pick<ForkConnection, "id" | "isDefault">[];
		projects: { id: string }[];
		agents: Parameters<typeof forkReviewerFor>[0];
		preferred: string;
	},
): ForkFlowDraft {
	const { kind, botId, connectionId } = saved;
	const bot = bots.find((item) => item.id === botId);
	const agent = saved.agent.agent || bot?.agent.agent || preferred;
	const [first, ...others] = projects;
	// Each automation has a project, but only these events of a bot use it.
	const ofBot =
		bot && !forkNeedsProject(kind)
			? (projects.find(({ id }) => bot.projectIds.includes(id)) ?? first)
			: undefined;
	const project = ofBot ?? (others.length ? undefined : first);
	const account = connectionId
		? accounts.find((item) => item.id === connectionId)
		: (accounts.find((item) => item.isDefault) ?? accounts[0]);
	return {
		...saved,
		botId: botId === null ? null : (bot?.id ?? ""),
		steps: botId === null ? saved.steps : null,
		connectionId: account?.id ?? "",
		projectId: saved.projectId || (project?.id ?? ""),
		agent: { ...saved.agent, agent },
		reviewAgent:
			saved.reviewAgent === undefined
				? forkReviewerFor(agents, agent)
				: saved.reviewAgent,
	};
}

/** The name of a flow that the user did not name: where it starts, and for what. */
export function forkFlowName(
	draft: Pick<ForkFlowDraft, "kind" | "jql" | "sentry">,
	{ source, project }: { source: string; project: string },
): string {
	const what =
		draft.kind === "sentry"
			? draft.sentry.projects.slice(0, 3).join(", ")
			: draft.kind === "jira"
				? forkQueryProject(draft.jql)
				: "";
	return [source, what || project].filter(Boolean).join(" · ").slice(0, 200);
}

/** Whether the flow makes the ticket itself. A Jira issue already is one. */
export function forkFlowUsesTicket(
	draft: Pick<ForkFlowDraft, "kind" | "steps">,
): boolean {
	return draft.kind !== "jira" && !!draft.steps && draft.steps.ticket !== "off";
}

/** Another agent that can chat, so that the review does not come from the author. */
export function forkReviewerFor(
	agents: { id: string; launchPresetId?: string }[],
	author: string,
): ForkFlowAgent | null {
	const own = agents.find((agent) => agent.id === author);
	const other = agents.find(
		(agent) =>
			agent.id !== author && agent.launchPresetId !== own?.launchPresetId,
	);
	return other ? { agent: other.id } : null;
}

function changed(text: string, standard: string): string | null {
	const own = text.trim();
	return own && own !== standard ? own : null;
}

export function forkFlowConfigOf(
	draft: ForkFlowDraft & { steps: ForkFlowSteps },
	language: string | null,
): ForkFlowConfig {
	const makesTicket = forkFlowUsesTicket(draft) && !!draft.ticket;
	return {
		steps: makesTicket ? draft.steps : { ...draft.steps, ticket: "off" },
		ticket: makesTicket ? draft.ticket : null,
		implementAgent: draft.implementAgent,
		reviewAgent: draft.reviewAgent ?? null,
		implementPrompt: changed(
			draft.implementPrompt,
			FORK_FLOW_PROMPTS.implement,
		),
		reviewPrompt: changed(draft.reviewPrompt, FORK_FLOW_PROMPTS.review),
		checkCommand: draft.checkCommand.trim() || null,
		checkTries: draft.checkTries,
		targetBranch: draft.targetBranch.trim() || null,
		draft: draft.draftPullRequest,
		language,
	};
}

export type ForkFlowGap =
	| ForkScheduleGap
	| "bot"
	| "connection"
	| "query"
	| "project"
	| "ticket"
	| "agent"
	| "status"
	| "prompt";

/** The first thing that is still missing before the draft can be saved. */
export function forkFlowGap(draft: ForkFlowDraft): ForkFlowGap | null {
	const { kind, jiraStart } = draft;
	if ((kind === "jira" || kind === "sentry") && !draft.connectionId)
		return "connection";
	if (
		(kind === "jira" && !draft.jql.trim()) ||
		(kind === "sentry" && !draft.sentry.query.trim())
	)
		return "query";
	const time =
		kind === "schedule" ? forkScheduleGap(draft.schedule.entries) : null;
	if (time) return time;
	if (draft.botId === "") return "bot";
	if (!draft.projectId) return "project";
	if (forkFlowUsesTicket(draft) && !draft.ticket) return "ticket";
	if (!draft.agent.agent) return "agent";
	if (
		typeof jiraStart === "object" &&
		(!jiraStart.projectKey || !jiraStart.statusId)
	)
		return "status";
	return draft.prompt.trim() ? null : "prompt";
}

export function forkFlowRequest(
	draft: ForkFlowDraft,
	{ name, language }: { name: string; language: string | null },
): ForkAutomationRequest {
	const { kind, steps, agent, botId } = draft;
	const flow =
		steps && !botId ? forkFlowConfigOf({ ...draft, steps }, language) : null;
	return {
		connectionId: draft.connectionId,
		projectId: draft.projectId,
		name: draft.name.trim() || name,
		jql: kind === "jira" ? draft.jql : "",
		agent: agent.agent,
		launch: botId
			? undefined
			: {
					surface: flow ? "chat" : agent.surface,
					model: agent.model,
					effort: agent.effort,
					ultracode: agent.ultracode,
					accountSelection: agent.accountSelection,
				},
		prompt: draft.prompt,
		options: {
			sourceKind: kind,
			flow,
			botId,
			...(kind === "schedule"
				? { schedule: forkScheduleConfig(draft.schedule) }
				: {}),
			...(kind === "sentry" ? { sentry: draft.sentry } : {}),
			...(kind === "jira" || flow?.ticket
				? { jiraStart: draft.jiraStart }
				: {}),
			workspaceTags: draft.tags,
			refire: draft.refire,
			catchupMinutes: draft.catchupMinutes,
			verifyCommand: flow || botId ? null : draft.checkCommand.trim() || null,
			retryLimit: draft.retryLimit,
			targetLimit: draft.targetLimit,
		},
	};
}
