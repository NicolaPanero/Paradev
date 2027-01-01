import type {
	ForkConnection,
	ForkProviderId,
} from "@superset/shared/fork-integrations";
import type { HostServiceClient } from "../host-target";
import { presetOf } from "./agent-choice";
import { pick } from "./pick";

/** What the user can choose from for a flow or a bot. */
export async function readHostLists(client: HostServiceClient) {
	const [{ connections }, projects, agents, bots] = await Promise.all([
		client.forkConnections.list.query(),
		client.project.list.query(),
		client.settings.agentConfigs.list.query(),
		client.forkTasks.botList.query(),
	]);
	return { connections, projects, agents, bots };
}
export type HostLists = Awaited<ReturnType<typeof readHostLists>>;

/** The GitHub or Bitbucket repository of each project that has one. */
export async function readRepositories(client: HostServiceClient) {
	const projects = await client.forkScm.projects.query();
	return new Map(
		projects.map(({ projectId, repository }) => [projectId, repository]),
	);
}

export const findProject = ({ projects }: HostLists, wanted: string) =>
	pick(projects, wanted, "project", (project) => [project.name]);

export const findBot = ({ bots }: Pick<HostLists, "bots">, wanted: string) =>
	pick(bots, wanted, "bot", (bot) => [bot.name]);

export const accountsOf = (
	{ connections }: Pick<HostLists, "connections">,
	provider: ForkProviderId,
) => connections.filter((item) => item.provider === provider && item.enabled);

export const accountName = ({ label, site, identity }: ForkConnection) =>
	[label, site?.replace(/^https:\/\//, "")].filter(Boolean).join(" · ") ||
	identity?.login ||
	"account";

export const findAccount = (
	lists: Pick<HostLists, "connections">,
	provider: ForkProviderId,
	wanted: string,
) =>
	pick(accountsOf(lists, provider), wanted, `${provider} account`, (item) => [
		item.label,
		item.site,
		item.site?.replace(/^https:\/\//, ""),
		item.identity?.login,
		item.identity?.name,
	]);

/** Agents that a flow can propose for the review. */
export async function reviewers(
	client: HostServiceClient,
	{ agents }: Pick<HostLists, "agents">,
) {
	const ready = await client.forkTasks.flowReviewers.query();
	return agents
		.filter(({ id }) => ready.includes(id))
		.map((agent) => ({ id: agent.id, launchPresetId: presetOf(agent) }));
}
