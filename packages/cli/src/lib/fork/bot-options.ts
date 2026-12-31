import {
	boolean,
	CLIError,
	number,
	string,
	type TypeOf,
} from "@superset/cli-framework";
import {
	FORK_BOT_LIMITS,
	FORK_BOT_PROFILES,
	type ForkBot,
	type ForkBotSettings,
} from "@superset/shared/fork-integrations";
import type { HostServiceClient } from "../host-target";
import {
	AGENT_WORDS,
	agentOptions,
	chooseAgent,
	readAgentWords,
} from "./agent-choice";
import { readLanguage } from "./flow-options";
import { findProject, type HostLists } from "./host-lists";
import { readText } from "./read-text";

const { wakes, work } = FORK_BOT_LIMITS;
const NONE = "none";

export const botSettingOptions = {
	name: string().desc("Name of the bot"),
	role: string().desc(
		"Who the bot is: its task, what it decides alone and what it asks the user",
	),
	roleFile: string().desc("File with the role, or - for stdin"),
	profile: string()
		.enum(...FORK_BOT_PROFILES)
		.desc(
			"Permissions. In a sandbox: `observer` only reads, `developer` asks before each piece of work, `autonomous` starts work alone. `full` has the whole computer (default: developer)",
		),
	confirmFullAccess: boolean().desc(
		"The user said yes to a bot with access to the whole computer",
	),
	project: string()
		.variadic()
		.desc(
			"Project where the bot can start work, by name or ID. Repeatable. The list replaces the old one; `none` empties it",
		),
	readOnlyProject: string()
		.variadic()
		.desc(
			"One of its projects that the bot can only read. Repeatable, written the same way",
		),
	...agentOptions,
	worker: string().desc(
		`Agent for the work the bot gives away, ${AGENT_WORDS}. \`none\` for the bot's own`,
	),
	wakes: number()
		.int()
		.min(wakes.min)
		.max(wakes.max)
		.desc(`Times a day that events can wake it (default: ${wakes.initial})`),
	agentsAtOnce: number()
		.int()
		.min(work.min)
		.max(work.max)
		.desc(
			`Agents that work for it at the same time (default: ${work.initial})`,
		),
	workspaces: number()
		.int()
		.min(1)
		.max(100)
		.desc("Workspaces a day, for a bot in a sandbox (default: 10)"),
	requests: number()
		.int()
		.min(1)
		.max(10_000)
		.desc("Model requests a day, for a bot in a sandbox (default: 200)"),
	minutes: number()
		.int()
		.min(1)
		.max(1440)
		.desc("Minutes for each piece of work, in a sandbox (default: 60)"),
	language: string().desc(
		"Language in which the bot writes to the user, such as Italiano, or `default` for English",
	),
	local: boolean().desc("The bot is on this machine (always the case)"),
};
export type BotWords = Partial<TypeOf<typeof botSettingOptions>>;

const NEW_BOT: Omit<ForkBotSettings, "name" | "face" | "role" | "agent"> = {
	profile: "developer",
	maxMinutes: 60,
	maxRequests: 200,
	maxDelegations: 10,
	readOnlyProjects: [],
	worker: null,
	projectIds: [],
	language: null,
	maxWakes: wakes.initial,
	maxWork: work.initial,
};

/** What the host saves for a new bot, or for one that changes. */
export async function botSettings(
	client: HostServiceClient,
	lists: HostLists,
	words: BotWords,
	bot?: ForkBot,
): Promise<ForkBotSettings & { confirmFullAccess?: true }> {
	const old = bot ?? NEW_BOT;
	const name = words.name?.trim() || bot?.name;
	const role = readText(words.role, words.roleFile)?.trim() || bot?.role;
	if (!name || !role)
		throw new CLIError(
			"The bot is not complete, so nothing was saved",
			name ? "Pass --role or --role-file" : "Pass --name",
		);
	const projects = (
		wanted: string[] | undefined,
		previous: string[] | undefined,
	) =>
		wanted
			? wanted
					.filter((project) => project !== NONE)
					.map((project) => findProject(lists, project).id)
			: (previous ?? []).filter((id) =>
					lists.projects.some((project) => project.id === id),
				);
	const projectIds = projects(words.project, old.projectIds);
	const readOnly = projects(words.readOnlyProject, old.readOnlyProjects);
	const outside = readOnly.find((id) => !projectIds.includes(id));
	if (words.readOnlyProject && outside)
		throw new CLIError(
			`${findProject(lists, outside).name} is not a project of this bot`,
			"Name it with --project too, together with the others",
		);
	const profile = words.profile ?? old.profile ?? "developer";
	const wasFull = bot?.profile === "full";
	if (profile === "full" && !wasFull && !words.confirmFullAccess)
		throw new CLIError(
			"Full access lets the bot use the whole computer without asking",
			"Ask the user. After an explicit yes, pass --confirm-full-access",
		);
	return {
		name,
		role,
		// The same text always gives the same face.
		face: bot?.face ?? name,
		profile,
		...(profile === "full" ? { confirmFullAccess: true } : {}),
		agent: await chooseAgent(client, lists.agents, words, bot?.agent),
		worker:
			words.worker == null
				? old.worker
				: words.worker === NONE
					? null
					: await chooseAgent(
							client,
							lists.agents,
							readAgentWords(words.worker),
							old.worker ?? undefined,
						),
		projectIds,
		readOnlyProjects: readOnly.filter((id) => projectIds.includes(id)),
		language: readLanguage(words.language, old.language),
		maxWakes: words.wakes ?? old.maxWakes,
		maxWork: words.agentsAtOnce ?? old.maxWork,
		maxDelegations: words.workspaces ?? old.maxDelegations,
		maxRequests: words.requests ?? old.maxRequests,
		maxMinutes: words.minutes ?? old.maxMinutes,
	};
}
