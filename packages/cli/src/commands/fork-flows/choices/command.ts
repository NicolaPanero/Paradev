import { CLIError, string } from "@superset/cli-framework";
import { forkOpenToAgents } from "@superset/shared/fork-integrations";
import { command } from "../../../lib/command";
import { agentConfigOf, presetOf } from "../../../lib/fork/agent-choice";
import {
	accountName,
	readHostLists,
	readRepositories,
} from "../../../lib/fork/host-lists";
import type { HostServiceClient } from "../../../lib/host-target";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

/** The options of `create` that take these settings of an agent. */
const OPTIONS: Record<string, string> = {
	model: "--model",
	thought_level: "--effort",
};

async function readModels(
	client: HostServiceClient,
	{ id, label }: { id: string; label: string },
) {
	const { configOptions } = await client.agents.modelCatalog
		.query({ agent: id })
		.catch((error: Error) => {
			throw new CLIError(
				`The models of ${label} cannot be read: ${error.message}`,
				"See the accounts with: paradev fork-accounts list",
			);
		});
	return configOptions.flatMap((setting) => {
		const option = OPTIONS[setting.category ?? ""];
		if (option && "options" in setting)
			return [{ option, values: setting.options }];
		return setting.id === "ultracode" ? [{ option: "--ultracode" }] : [];
	});
}

export default command({
	description:
		"List what a flow or a bot can use: projects, bots, connected accounts, agents with their accounts and models",
	options: {
		models: string().desc("Also list the models and efforts of this agent"),
		...localOption,
	},
	run: async ({ ctx, options }) => {
		const client = await resolveHostClient(ctx, {});
		const [lists, ready, repositories] = await Promise.all([
			readHostLists(client),
			client.forkTasks.flowReviewers.query(),
			readRepositories(client),
		]);
		const agents = await Promise.all(
			lists.agents.map(async (agent) => {
				const preset = presetOf(agent);
				const about = { id: agent.id, name: agent.label, preset };
				if (!["claude", "codex"].includes(preset)) return about;
				const accounts = await client.agents.accountOptions.query({
					agent: preset,
					isolated: true,
				});
				return {
					...about,
					canStart: ready.includes(agent.id),
					accounts: accounts
						.filter((account) => account.selection)
						.map((account) => account.label),
				};
			}),
		);
		const models =
			options.models &&
			(await readModels(client, agentConfigOf(lists.agents, options.models)));
		return {
			data: {
				projects: lists.projects.map(({ id, name }) => {
					const found = repositories.get(id);
					return {
						id,
						name,
						repository: found
							? `${found.host}/${found.owner}/${found.name}`
							: "not on GitHub or Bitbucket",
					};
				}),
				bots: lists.bots.map(({ id, name }) => ({ id, name })),
				connections: lists.connections
					.filter((account) => account.enabled)
					.map((account) => ({
						id: account.id,
						provider: account.provider,
						name: accountName(account),
						isDefault: account.isDefault ?? false,
						agentsCanUseIt: forkOpenToAgents(account),
					})),
				agents,
				...(models ? { models } : {}),
			},
		};
	},
});
