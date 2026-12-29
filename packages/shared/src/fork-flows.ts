import type { ForkPullRequest, ForkTaskLink } from "./fork-integrations";

export const FORK_FLOW_STEPS = [
	"ticket",
	"analyze",
	"implement",
	"verify",
	"pull_request",
] as const;
export type ForkFlowStep = (typeof FORK_FLOW_STEPS)[number];
export type ForkFlowStepMode = "auto" | "ask" | "off";
export type ForkFlowSteps = Record<ForkFlowStep, ForkFlowStepMode>;

export const FORK_FLOW_STEP_MODES: Record<
	ForkFlowStep,
	readonly ForkFlowStepMode[]
> = {
	ticket: ["ask", "auto", "off"],
	analyze: ["ask", "auto"],
	implement: ["ask", "auto"],
	verify: ["auto", "off"],
	pull_request: ["ask", "auto", "off"],
};

export const FORK_FLOW_PRESETS = {
	step_by_step: {
		ticket: "ask",
		analyze: "ask",
		implement: "ask",
		verify: "auto",
		pull_request: "ask",
	},
	approve_fix: {
		ticket: "ask",
		analyze: "auto",
		implement: "ask",
		verify: "auto",
		pull_request: "auto",
	},
	full_auto: {
		ticket: "auto",
		analyze: "auto",
		implement: "auto",
		verify: "auto",
		pull_request: "auto",
	},
} as const satisfies Record<string, ForkFlowSteps>;
export type ForkFlowPreset = keyof typeof FORK_FLOW_PRESETS;

/** The preset these steps match. A flow without a ticket step ignores it. */
export function forkFlowPreset(
	steps: ForkFlowSteps,
	hasTicket = true,
): ForkFlowPreset | null {
	const presets = Object.entries(FORK_FLOW_PRESETS) as [
		ForkFlowPreset,
		ForkFlowSteps,
	][];
	return (
		presets.find(([, preset]) =>
			FORK_FLOW_STEPS.every(
				(step) =>
					(step === "ticket" && !hasTicket) || preset[step] === steps[step],
			),
		)?.[0] ?? null
	);
}

export interface ForkFlowAgent {
	agent: string;
	model?: string;
	effort?: string;
	ultracode?: boolean;
	accountSelection?: string;
}

/** Where a flow files a new ticket, and the values it fills in by itself. */
export interface ForkFlowTicketTarget {
	connectionId: string;
	projectKey: string;
	issueTypeId: string;
	issueTypeName?: string;
	fields: Record<string, unknown>;
}

/** Instructions a flow starts with. The user can change each of them. */
export const FORK_FLOW_PROMPTS: Record<ForkFlowReportKind, string> = {
	analyze:
		"Find the cause of this problem in the repository. Read the code that is involved and check your idea against it before you trust it. Then describe the smallest change that fixes the cause.",
	implement:
		"Make the change that the analysis describes. Keep it small, follow the rules and the style of this repository, and add or update a test when the repository tests this code.",
	review:
		"Review this change as someone who did not write it. Check that it fixes the cause, that it breaks nothing else, and that it follows the rules of this repository.",
};
export const FORK_FLOW_CHECK_TRIES = 3;
/** The sidebar folder of automation workspaces, unless the user names one. */
export const FORK_AUTOMATION_TAG = "automation";

export interface ForkFlowConfig {
	steps: ForkFlowSteps;
	ticket: ForkFlowTicketTarget | null;
	/** Agents of the later steps. Without one, the flow's own agent works. */
	implementAgent: ForkFlowAgent | null;
	reviewAgent: ForkFlowAgent | null;
	implementPrompt: string | null;
	reviewPrompt: string | null;
	checkCommand: string | null;
	/** Times a failed check goes back to the agent before the flow stops. */
	checkTries: number;
	targetBranch: string | null;
	draft: boolean;
	/** The language of the reports when the app is not in English. */
	language: string | null;
}

/**
 * `step` of a run is the step in progress ("working"), the one that needs an
 * approval to start ("waiting"), the one that could not end ("stopped") or the
 * last one ("ready": the user has the last word).
 */
export type ForkFlowRunState =
	| "working"
	| "waiting"
	| "stopped"
	| "ready"
	| "done"
	| "discarded";

export const FORK_FLOW_ACTIONS = [
	"merge",
	"approve",
	"approve_all",
	"changes",
	"retry",
	"continue",
	"skip",
	"complete",
	"discard",
] as const;
export type ForkFlowAction = (typeof FORK_FLOW_ACTIONS)[number];

export type ForkFlowReason =
	| "needs_info"
	| "no_change"
	| "not_sure"
	| "no_report"
	| "files_changed"
	| "no_commits"
	| "not_finished"
	| "check_failed"
	| "review_failed"
	| "agent_failed"
	| "launch_failed"
	| "to_check"
	| "ticket_failed"
	| "pull_request_failed"
	| "pull_request_closed";

export interface ForkFlowFinding {
	blocking: boolean;
	text: string;
	file?: string;
	line?: number;
}

/** What an agent reported at the end of its step. */
export interface ForkFlowReport {
	status: string | null;
	confidence: "high" | "medium" | "low" | null;
	summary: string;
	cause: string;
	points: string[];
	tests: string[];
	risks: string[];
	questions: string[];
	findings: ForkFlowFinding[];
	/** Title and text the agent wrote for the pull request. */
	title: string;
	description: string;
	/** The agent's longest message of the step. Lists of runs leave it out. */
	message: string;
}

export type ForkFlowReportKind = "analyze" | "implement" | "review";

export interface ForkFlowChecks {
	command: string;
	ok: boolean;
	output: string;
	/** Times the agent had to repair the result. */
	repairs: number;
}

export interface ForkFlowChanges {
	base: string;
	head: string;
	files: { path: string; added: number; removed: number }[];
	more: number;
}

export type ForkFlowPullRequest = Pick<
	ForkPullRequest,
	| "connectionId"
	| "repository"
	| "number"
	| "url"
	| "state"
	| "headCommit"
	| "isDraft"
	| "mergeMethods"
	| "defaultMergeMethod"
>;

export interface ForkSentryIssue {
	id: string;
	shortId: string;
	title: string;
	culprit: string;
	url: string;
	level: string;
	count: number;
	userCount: number;
	firstSeen: string;
	lastSeen: string;
	status: string;
	substatus: string | null;
	project: { id: string; slug: string; name: string };
}

export interface ForkSentryProject {
	id: string;
	slug: string;
	name: string;
	platform: string | null;
	environments: string[];
}

/** A search saved in Sentry that the account can see. */
export interface ForkSentryView {
	id: string;
	name: string;
	query: string;
	projects: string[];
	environments: string[];
	mine: boolean;
}

export const FORK_SENTRY_KINDS = ["new", "regressed", "escalating"] as const;
export type ForkSentryKind = (typeof FORK_SENTRY_KINDS)[number];
export const FORK_SENTRY_LEVELS = [
	"fatal",
	"error",
	"warning",
	"info",
] as const;
export type ForkSentryLevel = (typeof FORK_SENTRY_LEVELS)[number];

export interface ForkSentryFilters {
	kinds: ForkSentryKind[];
	levels: ForkSentryLevel[];
	minEvents: number;
}

/** What a flow reads from Sentry. `query` is Sentry's own search syntax. */
export interface ForkSentrySearch {
	projects: string[];
	environments: string[];
	query: string;
	/** The simple filters `query` was made from, or null when it was written. */
	filters: ForkSentryFilters | null;
}

export interface ForkFlowRunView {
	id: string;
	ruleId: string;
	ruleName: string;
	sourceKind: string;
	title: string;
	url: string | null;
	state: ForkFlowRunState;
	step: ForkFlowStep;
	/** The part of the "verify" step that is in progress. */
	phase: "check" | "review" | null;
	reason: ForkFlowReason | null;
	detail: string | null;
	steps: ForkFlowSteps;
	ticketTarget: ForkFlowTicketTarget | null;
	ticket: ForkTaskLink | null;
	/** Text proposed for the ticket that waits for approval. */
	draft: { summary: string; description: string } | null;
	sentry: ForkSentryIssue | null;
	/** Without their long texts: `flowText` reads those named in `texts`. */
	reports: Partial<Record<ForkFlowReportKind, ForkFlowReport>>;
	texts: ForkFlowReportKind[];
	/** What the user can do now, the main action first. */
	actions: ForkFlowAction[];
	checks: ForkFlowChecks | null;
	changes: ForkFlowChanges | null;
	pullRequest: ForkFlowPullRequest | null;
	workspaceId: string | null;
	terminalId: string | null;
	agentState: string | null;
	queueReason: "paused" | "global" | "project" | "pending" | null;
	createdAt: number;
	updatedAt: number;
}
