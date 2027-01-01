import type { ForkFlowAgent } from "./fork-flows";
import type { ForkSchedule } from "./fork-schedule";

export const FORK_BOT_LIMITS = {
	/** Times a day that events may wake a bot. Messages of the user do not count. */
	wakes: { initial: 40, min: 1, max: 500 },
	/** Pieces of work that other agents do for a bot at the same time. */
	work: { initial: 3, min: 1, max: 10 },
	bots: 50,
	options: 4,
} as const;

export const FORK_BOT_PROFILES = [
	"observer",
	"developer",
	"autonomous",
	"full",
] as const;
export type ForkBotProfile = (typeof FORK_BOT_PROFILES)[number];

/** The agents that a protected bot can use, by the name of their program. */
export const FORK_BOT_AGENTS = [
	"claude",
	"codex",
	"cursor-agent",
	"grok",
] as const;
export type ForkBotAgent = (typeof FORK_BOT_AGENTS)[number];

/** What the user chooses for a bot. */
export interface ForkBotSettings {
	profile?: ForkBotProfile;
	readOnlyProjects?: string[];
	maxDelegations?: number;
	maxMinutes?: number;
	maxRequests?: number;
	name: string;
	/** Any text: the same text always gives the same face. */
	face: string;
	role: string;
	agent: ForkFlowAgent;
	/** The agent that does the work the bot gives away, or null for the bot's own. */
	worker: ForkFlowAgent | null;
	/** The projects where the bot may start work. */
	projectIds: string[];
	/** The language the bot writes to the user in, when the app is not in English. */
	language: string | null;
	maxWakes: number;
	maxWork: number;
}

/** What the state of a chat says when its agent runs in the bot sandbox. */
export const FORK_GUARDED_CHAT = { forkGuarded: true } as const;

export function forkIsGuardedChat(
	state: Record<string, unknown> | null,
): boolean {
	return state?.forkGuarded === FORK_GUARDED_CHAT.forkGuarded;
}

/**
 * `needs_input`: its chat waits for an answer. `limited`: the account of its
 * chat reached a usage limit. `request_limit`: the bot made its model requests
 * for today. `daily_limit`: events wait until tomorrow.
 */
export type ForkBotState =
	| "idle"
	| "starting"
	| "working"
	| "needs_input"
	| "limited"
	| "request_limit"
	| "daily_limit"
	| "paused";

export type ForkBotEventSource =
	| "message"
	| "answer"
	| "work"
	| "jira"
	| "sentry"
	| "manual"
	| "pr_comments"
	| "ci_failure"
	| "schedule";

export type ForkBotEventState =
	| "queued"
	| "delivered"
	| "done"
	| "failed"
	| "cancelled";

/** Something that woke the bot, or that will. */
export interface ForkBotEvent {
	id: string;
	source: ForkBotEventSource;
	title: string;
	url: string | null;
	state: ForkBotEventState;
	/** The user started it. */
	manual: boolean;
	/** The automation it comes from. */
	ruleName: string | null;
	error: string | null;
	createdAt: number;
	updatedAt: number;
}

/** Something only the user can decide. */
export interface ForkBotQuestion {
	id: string;
	question: string;
	/** Short answers to choose from. The user can always write another one. */
	options: string[];
	createdAt: number;
}

/** `limited`: the account of the agent reached a usage limit. */
export type ForkBotWorkState =
	| "starting"
	| "working"
	| "needs_input"
	| "limited"
	| "finished"
	| "failed"
	| "closed";

export const FORK_BOT_OPEN_WORK: readonly ForkBotWorkState[] = [
	"starting",
	"working",
	"needs_input",
	"limited",
];

/** Work that a bot gave to another agent, in a workspace of its own. */
export interface ForkBotWork {
	id: string;
	title: string;
	projectId: string;
	projectName: string | null;
	workspaceId: string | null;
	terminalId: string | null;
	branch: string | null;
	state: ForkBotWorkState;
	/** What the agent wrote last. */
	summary: string | null;
	createdAt: number;
	updatedAt: number;
}

export interface ForkBot extends ForkBotSettings {
	stopped?: boolean;
	requestsToday?: number;
	approvals?: {
		projectName?: string;
		id: string;
		projectId: string;
		title: string;
		prompt: string;
		createdAt: number;
	}[];
	id: string;
	state: ForkBotState;
	/** Events wait. It can still work, on what the user sent or what it already had. */
	paused: boolean;
	/** Why the bot paused itself. Null when the user paused it. */
	pausedReason: string | null;
	/** What it works on now. */
	workingOn: string | null;
	/** When the usage limit of its account ends, if known. */
	limitResetsAt: number | null;
	/** Its folder, as a workspace. Null until it is made. */
	workspaceId: string | null;
	/** Its open chat. */
	terminalId: string | null;
	lastReply: string | null;
	lastActiveAt: number | null;
	/** Tokens in the context of its chat. */
	context: { used: number; size: number } | null;
	/** The next event starts a new chat. */
	freshChat: boolean;
	wakesToday: number;
	/** Events that wait for their turn. */
	queued: number;
	/** When it tries again after a failure, if it waits for that. */
	retryAt: number | null;
	/** Events that failed and wait for a decision of the user. */
	failed: number;
	questions: ForkBotQuestion[];
	/** The work that is still open. */
	work: ForkBotWork[];
	/** The automations that wake it. */
	automations: {
		id: string;
		name: string;
		sourceKind: string;
		enabled: boolean;
		/** When it wakes the bot, for one that follows a schedule. */
		schedule?: ForkSchedule;
	}[];
	createdAt: number;
}

/** One bot with its latest activity. */
export interface ForkBotDetail extends ForkBot {
	decisions?: {
		id: string;
		title: string;
		projectId: string;
		updatedAt: number;
		state: string;
	}[];
	events: ForkBotEvent[];
	/** Work that ended, the latest first. */
	pastWork: ForkBotWork[];
}

/** What a bot wrote down to remember. `revision` protects its own changes. */
export interface ForkBotMemory {
	path: string;
	text: string;
	revision: string;
}

/** Whether a bot waits for the user. */
export function forkBotNeedsUser(
	bot: Pick<
		ForkBot,
		"approvals" | "state" | "questions" | "failed" | "pausedReason"
	> & {
		work: Pick<ForkBotWork, "state">[];
	},
): boolean {
	return (
		!!bot.approvals?.length ||
		bot.questions.length > 0 ||
		bot.failed > 0 ||
		bot.state === "needs_input" ||
		bot.pausedReason !== null ||
		bot.work.some((work) => work.state === "needs_input")
	);
}
