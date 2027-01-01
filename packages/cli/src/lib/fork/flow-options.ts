import {
	boolean,
	CLIError,
	number,
	string,
	type TypeOf,
} from "@superset/cli-framework";
import {
	FORK_FLOW_PROMPTS,
	FORK_FLOW_STARTS,
	FORK_FLOW_STEP_MODES,
	FORK_FLOW_STEPS,
	FORK_SCHEDULE_LIMITS,
	type ForkAutomationSourceKind,
	type ForkFlowAgent,
	type ForkFlowDraft,
	type ForkFlowGap,
	type ForkFlowPreset,
	type ForkFlowSteps,
	forkFilledDraft,
	forkFlowGap,
	forkFlowName,
	forkFlowRequest,
	forkFlowSteps,
	forkQueryProject,
	forkWithBot,
	forkWithSteps,
} from "@superset/shared/fork-integrations";
import type { HostServiceClient } from "../host-target";
import {
	AGENT_WORDS,
	agentOptions,
	chooseAgent,
	readAgentWords,
} from "./agent-choice";
import { refuseUnusedOptions } from "./flow-limits";
import {
	accountsOf,
	findAccount,
	findBot,
	findProject,
	type HostLists,
	reviewers,
} from "./host-lists";
import { pick } from "./pick";
import { readFields, readText } from "./read-text";
import {
	readDuration,
	readScheduleWords,
	SCHEDULE_EXAMPLES,
} from "./schedule-words";

export const TRIGGERS = [
	"schedule",
	"jira",
	"sentry",
	"manual",
	"pr-comments",
	"failed-checks",
] as const;
export type Trigger = (typeof TRIGGERS)[number];
const KINDS: Record<Trigger, ForkAutomationSourceKind> = {
	schedule: "schedule",
	jira: "jira",
	sentry: "sentry",
	manual: "manual",
	"pr-comments": "pr_comments",
	"failed-checks": "ci_failure",
};
export const kindOf = (trigger: Trigger) => KINDS[trigger];
export const triggerOf = (kind: string) =>
	TRIGGERS.find((trigger) => KINDS[trigger] === kind) ?? kind;

const SOURCE_NAMES: Record<ForkAutomationSourceKind, string> = {
	schedule: "Schedule",
	jira: "Jira",
	sentry: "Sentry",
	manual: "By hand",
	pr_comments: "Pull request comments",
	ci_failure: "Failed checks",
};

export const MODES = [
	"once",
	"step-by-step",
	"approve-fix",
	"full-auto",
] as const;
const PRESETS: Record<
	Exclude<(typeof MODES)[number], "once">,
	ForkFlowPreset
> = {
	"step-by-step": "step_by_step",
	"approve-fix": "approve_fix",
	"full-auto": "full_auto",
};
export const modeOf = (preset: ForkFlowPreset | null) =>
	MODES.find((mode) => mode !== "once" && PRESETS[mode] === preset) ?? "custom";

/** Words that take a choice away, or give it back to the app. */
const NONE = "none";
const DEFAULT = "default";

export const flowOptions = {
	name: string().desc("Name in the list (default: from the trigger)"),
	project: string().desc(
		"Project, by name or ID (default: the one of this workspace, or of the bot)",
	),
	bot: string().desc(
		"Bot that gets the events, by name or ID. `none` for a new agent each time",
	),
	mode: string()
		.enum(...MODES)
		.desc(
			"How much a run does: `once` follows the prompt and stops; the others go from the problem to a pull request and ask before each step (`step-by-step`), before the code change (`approve-fix`, the default) or never (`full-auto`). Only for jira, sentry and manual",
		),
	step: string()
		.variadic()
		.desc(
			`One step of the flow, as STEP=ask, STEP=auto or STEP=off. Steps: ${FORK_FLOW_STEPS.join(", ")}. Repeatable`,
		),
	prompt: string().desc("What the agent or the bot does with each event"),
	promptFile: string().desc("File with the prompt, or - for stdin"),
	when: string()
		.variadic()
		.desc(
			`Days, with times or an interval, such as ${SCHEDULE_EXAMPLES}. Repeat it for other days. At least ${FORK_SCHEDULE_LIMITS.minMinutes} minutes between two runs`,
		),
	timezone: string().desc("Time zone of the schedule (default: this computer)"),
	late: string().desc(
		"How late a missed run can still start, such as 0, 30m or 2h (default: 2h)",
	),
	connection: string().desc(
		"Jira or Sentry account, by name, site or ID (default: the default one)",
	),
	jql: string().desc("Jira query. Each issue that starts to match is an event"),
	jiraStatus: string().desc(
		"Status of the issue when work starts: `default` (settings of the Jira project), `keep`, or the name of a status",
	),
	again: boolean().desc(
		"Run again on an issue whose status changes and that still matches",
	),
	sentryProject: string()
		.variadic()
		.desc("Sentry project, by its slug. Repeatable. `none` for all"),
	sentryEnvironment: string()
		.variadic()
		.desc("Sentry environment. Repeatable. `none` for all"),
	sentryQuery: string().desc(
		"Search in Sentry's syntax (default: new, regressed and escalating errors)",
	),
	...agentOptions,
	implementAgent: string().desc(
		`Agent that changes the code, ${AGENT_WORDS}. \`none\` for the main agent`,
	),
	reviewAgent: string().desc(
		"Agent that reviews the change, written the same way (default: another agent when there is one)",
	),
	implementPrompt: string().desc(
		"Instructions of the code change, or `default`",
	),
	reviewPrompt: string().desc("Instructions of the review, or `default`"),
	check: string().desc(
		"Command that checks the result in the workspace, or `none`",
	),
	checkTries: number()
		.int()
		.min(0)
		.max(10)
		.desc("Times a failed check goes back to the agent (default: 3)"),
	ticketProject: string().desc(
		"Key of the Jira project where the flow files a ticket, or `none`",
	),
	ticketType: string().desc("Type of the ticket, by its name in Jira"),
	ticketField: string()
		.variadic()
		.desc('A field that Jira asks for, as "Name=Value". Repeatable'),
	ticketConnection: string().desc(
		"Jira account of the ticket (default: the default one)",
	),
	targetBranch: string().desc(
		"Branch of the pull request, or `default` for the one the workspace starts from",
	),
	draft: boolean().desc("Open the pull request as a draft"),
	tag: string()
		.variadic()
		.desc(
			"Sidebar folder of the workspaces. Repeatable. `default` for the folder of all automations, `none` for no folder",
		),
	launchTries: number()
		.int()
		.min(1)
		.max(5)
		.desc("Times a launch that fails is tried"),
	pullRequestLimit: number()
		.int()
		.min(0)
		.max(50)
		.desc("Most runs for the same pull request (0 for no limit)"),
	language: string().desc(
		"Language of the reports of a flow, such as Italiano, or `default` for English",
	),
	local: boolean().desc("The automation is on this machine (always the case)"),
};

export type FlowWords = Partial<TypeOf<typeof flowOptions>>;

const GAPS: Record<ForkFlowGap, string> = {
	days: "Pass --when with days",
	times: "Pass --when with times",
	interval: `Pass --when with an interval from ${FORK_SCHEDULE_LIMITS.minMinutes} minutes to less than a day`,
	window: "In --when, the end of the interval must come after its start",
	bot: "Pass --bot",
	connection:
		"No account is connected for this trigger. The user connects it in Settings > Fork Settings > Connections",
	query: "Pass --jql for Jira, or --sentry-query for Sentry",
	project: "Pass --project",
	ticket: "Pass --ticket-project",
	agent: "Pass --agent",
	status: "Pass --jira-status",
	prompt: "Pass --prompt or --prompt-file",
};

const list = (values: string[] | null | undefined) =>
	values?.length === 1 && values[0] === NONE ? [] : (values ?? undefined);

function readSteps(
	steps: ForkFlowSteps,
	words: string[] | null | undefined,
): ForkFlowSteps {
	const next = { ...steps };
	for (const word of words ?? []) {
		const [name = "", mode] = word.split("=").map((part) => part.trim());
		const step = FORK_FLOW_STEPS.find((item) => item === name);
		const modes = step && FORK_FLOW_STEP_MODES[step];
		const chosen = modes?.find((item) => item === mode);
		if (!step || !chosen)
			throw new CLIError(
				`"${word}" is not a step of a flow`,
				`Pass --step ${step ?? "analyze"}=${(modes ?? ["ask", "auto"]).join(" or =")}`,
			);
		next[step] = chosen;
	}
	return next;
}

async function otherAgent(
	client: HostServiceClient,
	{ agents }: HostLists,
	words: string,
	previous: ForkFlowAgent | null | undefined,
): Promise<ForkFlowAgent | null> {
	if (words === NONE) return null;
	return chooseAgent(
		client,
		agents,
		readAgentWords(words),
		previous ?? undefined,
	);
}

async function jiraStatus(
	client: HostServiceClient,
	draft: ForkFlowDraft,
	wanted: string,
): Promise<ForkFlowDraft["jiraStart"]> {
	if (wanted === "keep") return "keep";
	if (wanted === DEFAULT) return "inherit";
	const place = draft.ticket ?? {
		connectionId: draft.connectionId,
		projectKey: forkQueryProject(draft.jql),
	};
	if (!place.projectKey)
		throw new CLIError(
			"A status needs a query for one Jira project",
			"Start the JQL with project = KEY, or pass --jira-status keep",
		);
	const statuses = await client.forkTasks.projectStatuses.query(place);
	const status = pick(statuses, wanted, "status", (item) => [item.name]);
	return {
		projectKey: place.projectKey,
		statusId: status.id,
		statusName: status.name,
	};
}

/** The draft with every choice that the options name. */
export async function applyFlowOptions(
	client: HostServiceClient,
	lists: HostLists,
	start: ForkFlowDraft,
	words: FlowWords,
): Promise<ForkFlowDraft> {
	let draft = { ...start };
	const { kind } = draft;
	const change = (patch: Partial<ForkFlowDraft>) => {
		draft = { ...draft, ...patch };
	};
	if (words.name != null) change({ name: words.name });
	if (words.project != null)
		change({ projectId: findProject(lists, words.project).id });
	if (words.bot != null)
		draft = forkWithBot(
			draft,
			words.bot === NONE ? null : findBot(lists, words.bot).id,
		);
	const hasBot = draft.botId !== null;
	const canFlow = FORK_FLOW_STARTS.includes(kind) && !hasBot;
	const wantsFlow = words.step?.length || (words.mode && words.mode !== "once");
	if (wantsFlow && !canFlow)
		throw new CLIError(
			hasBot
				? "A bot decides by itself what to do, so it has no flow"
				: "This trigger starts a single run, not a flow",
			"Leave out --mode and --step",
		);
	const isFlow =
		canFlow && (words.mode ? words.mode !== "once" : !!draft.steps);
	refuseUnusedOptions(words, { kind, hasBot, isFlow });

	const provider = kind === "sentry" || kind === "jira" ? kind : null;
	if (words.connection != null) {
		if (!provider)
			throw new CLIError("Only jira and sentry triggers use --connection");
		change({
			connectionId: findAccount(lists, provider, words.connection).id,
		});
	} else if (provider && !draft.connectionId) {
		const accounts = accountsOf(lists, provider);
		change({
			connectionId: (accounts.find((item) => item.isDefault) ?? accounts[0])
				?.id,
		});
	}
	if (words.jql != null) change({ jql: words.jql });
	if (words.again != null)
		change({ refire: words.again ? "status_change" : "never" });
	const projects = list(words.sentryProject);
	const environments = list(words.sentryEnvironment);
	change({
		sentry: {
			...draft.sentry,
			...(projects ? { projects } : {}),
			...(environments ? { environments } : {}),
			...(words.sentryQuery != null
				? { query: words.sentryQuery, filters: null }
				: {}),
		},
	});

	if (words.when?.length)
		change({
			schedule: {
				...draft.schedule,
				entries: words.when.map(readScheduleWords),
			},
		});
	if (words.timezone != null)
		change({ schedule: { ...draft.schedule, timeZone: words.timezone } });
	if (words.late != null) change({ catchupMinutes: readDuration(words.late) });

	if (words.ticketProject === NONE) change({ ticket: null });
	else if (
		[
			words.ticketProject,
			words.ticketType,
			words.ticketConnection,
			words.ticketField?.[0],
		].some((word) => word != null)
	) {
		const projectKey = (
			words.ticketProject ?? draft.ticket?.projectKey
		)?.toUpperCase();
		const accounts = accountsOf(lists, "jira");
		const connectionId =
			words.ticketConnection != null
				? findAccount(lists, "jira", words.ticketConnection).id
				: (draft.ticket?.connectionId ??
					(accounts.find((item) => item.isDefault) ?? accounts[0])?.id);
		if (!projectKey || !connectionId)
			throw new CLIError(
				connectionId ? "No Jira project" : "Jira is not connected",
				connectionId
					? "Pass --ticket-project"
					: "The user connects it in Settings > Fork Settings > Connections",
			);
		change({
			ticket: await client.forkTasks.ticketTarget.query({
				connectionId,
				projectKey,
				type:
					words.ticketType ??
					(projectKey === draft.ticket?.projectKey
						? draft.ticket.issueTypeId
						: undefined),
				fields: readFields(words.ticketField, "--ticket-field"),
			}),
		});
	}

	const hasTicket = !!draft.ticket && kind !== "jira";
	if (words.mode === "once") draft = forkWithSteps(draft, null);
	else if (words.mode)
		draft = forkWithSteps(draft, forkFlowSteps(PRESETS[words.mode], hasTicket));
	else if (draft.steps && hasTicket && draft.steps.ticket === "off")
		draft = forkWithSteps(draft, { ...draft.steps, ticket: "ask" });
	else if (draft.steps && !hasTicket)
		draft = forkWithSteps(draft, { ...draft.steps, ticket: "off" });
	if (draft.steps) change({ steps: readSteps(draft.steps, words.step) });

	const prompt = readText(words.prompt, words.promptFile);
	if (prompt !== undefined) change({ prompt: prompt.trim() });
	const ofBot = lists.bots.find((bot) => bot.id === draft.botId)?.agent;
	if (!draft.agent.agent && ofBot)
		change({ agent: { ...draft.agent, ...ofBot } });
	const surface = draft.agent.surface;
	change({
		agent: {
			...(await chooseAgent(
				client,
				lists.agents,
				words,
				draft.agent.agent ? draft.agent : undefined,
			)),
			surface,
		},
	});
	if (words.implementAgent != null)
		change({
			implementAgent: await otherAgent(
				client,
				lists,
				words.implementAgent,
				draft.implementAgent,
			),
		});
	if (words.reviewAgent != null)
		change({
			reviewAgent: await otherAgent(
				client,
				lists,
				words.reviewAgent,
				draft.reviewAgent,
			),
		});
	const { implement, review } = FORK_FLOW_PROMPTS;
	if (words.implementPrompt != null)
		change({
			implementPrompt:
				words.implementPrompt === DEFAULT ? implement : words.implementPrompt,
		});
	if (words.reviewPrompt != null)
		change({
			reviewPrompt:
				words.reviewPrompt === DEFAULT ? review : words.reviewPrompt,
		});
	if (words.check != null)
		change({ checkCommand: words.check === NONE ? "" : words.check });
	if (words.checkTries != null) change({ checkTries: words.checkTries });
	if (words.targetBranch != null)
		change({
			targetBranch: words.targetBranch === DEFAULT ? "" : words.targetBranch,
		});
	if (words.draft != null) change({ draftPullRequest: words.draft });
	if (words.tag?.length)
		change({
			tags: words.tag[0] === DEFAULT ? null : (list(words.tag) ?? null),
		});
	if (words.launchTries != null) change({ retryLimit: words.launchTries });
	if (words.pullRequestLimit != null)
		change({ targetLimit: words.pullRequestLimit || null });
	if (words.jiraStatus != null)
		change({ jiraStart: await jiraStatus(client, draft, words.jiraStatus) });
	if (words.language != null && (!draft.steps || draft.botId))
		throw new CLIError(
			"Only a flow has --language",
			draft.botId
				? "The bot has its own: fork-bots update NAME --language LANGUAGE"
				: "Write the prompt in the language of the report",
		);
	return draft;
}

export const readLanguage = (
	wanted: string | null | undefined,
	previous: string | null,
) => (wanted == null ? previous : wanted === DEFAULT ? null : wanted);

/** What the host saves, or an error that names the first missing option. */
export async function flowRequest(
	client: HostServiceClient,
	lists: HostLists,
	saved: ForkFlowDraft,
	language: string | null,
) {
	const draft = forkFilledDraft(saved, {
		bots: lists.bots,
		accounts:
			saved.kind === "sentry" || saved.kind === "jira"
				? accountsOf(lists, saved.kind)
				: [],
		projects: lists.projects,
		agents:
			saved.steps && saved.reviewAgent === undefined
				? await reviewers(client, lists)
				: [],
		preferred: saved.agent.agent,
	});
	const gap = forkFlowGap(draft);
	if (gap)
		throw new CLIError(
			"The automation is not complete, so nothing was saved",
			GAPS[gap],
		);
	const project = lists.projects.find((item) => item.id === draft.projectId);
	return forkFlowRequest(draft, {
		name: forkFlowName(draft, {
			source: SOURCE_NAMES[draft.kind],
			project: project?.name ?? "",
		}),
		language,
	});
}
