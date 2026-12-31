import { boolean, CLIError, string } from "@superset/cli-framework";
import { resolveAgentLaunchPresetId } from "@superset/shared/agent-models";
import type { ForkFlowAgent } from "@superset/shared/fork-integrations";
import type { HostServiceClient } from "../host-target";
import { pick, sameText } from "./pick";

type AgentConfig = Awaited<
	ReturnType<HostServiceClient["settings"]["agentConfigs"]["list"]["query"]>
>[number];

/** Agents whose accounts the app keeps apart. */
const WITH_ACCOUNTS = ["claude", "codex"];
/** Gives the choice back to the agent. */
const DEFAULT = "default";
export const AGENT_WORDS =
	'such as codex or "codex, model=MODEL, effort=high, account=Work"';

export const agentOptions = {
	agent: string().desc("Agent, by name or ID, such as claude or codex"),
	model: string().desc("Model of the agent, or `default`"),
	effort: string().desc("Reasoning effort, such as low or high, or `default`"),
	ultracode: boolean().desc("Use Ultracode, for a Claude that has it"),
	account: string().desc(
		"Account of Claude or Codex, by its name in the app, or `default`",
	),
};

export interface AgentWords {
	agent?: string | null;
	model?: string | null;
	effort?: string | null;
	ultracode?: boolean | null;
	account?: string | null;
}

export const presetOf = ({ presetId, command }: AgentConfig) =>
	resolveAgentLaunchPresetId(presetId, command);

export function agentConfigOf(agents: AgentConfig[], wanted: string) {
	return (
		agents.find((agent) => agent.id === wanted) ??
		agents.find((agent) => sameText(agent.presetId, wanted)) ??
		pick(agents, wanted, "agent", (agent) => [agent.label])
	);
}

const readAccounts = (client: HostServiceClient, agent: string) =>
	client.agents.accountOptions.query({ agent, isolated: true });

/** The names of the accounts, by the selection that is saved. */
export type AccountLabels = Map<string, string>;

export async function readAccountLabels(
	client: HostServiceClient,
): Promise<AccountLabels> {
	const accounts = await Promise.all(
		WITH_ACCOUNTS.map((agent) => readAccounts(client, agent)),
	);
	return new Map(
		accounts
			.flat()
			.flatMap(({ selection, label }) =>
				selection ? [[selection, label] as const] : [],
			),
	);
}

/** The selection of an account that the user names. */
export async function accountOf(
	client: HostServiceClient,
	preset: string,
	wanted: string,
): Promise<string | undefined> {
	if (!WITH_ACCOUNTS.includes(preset))
		throw new CLIError(
			"Only Claude and Codex have more than one account",
			"Leave the account out",
		);
	const accounts = await readAccounts(client, preset);
	const { id } = pick(
		accounts.map((account) => ({ ...account, id: account.selection ?? "" })),
		wanted,
		"account",
		(account) => [account.label, account.alias],
	);
	return id || undefined;
}

/** The agent these options name. What they leave out stays as it was. */
export async function chooseAgent(
	client: HostServiceClient,
	agents: AgentConfig[],
	words: AgentWords,
	previous?: ForkFlowAgent,
): Promise<ForkFlowAgent> {
	const config = agentConfigOf(
		agents,
		words.agent ?? previous?.agent ?? "claude",
	);
	const chosen: ForkFlowAgent =
		previous?.agent === config.id ? { ...previous } : { agent: config.id };
	for (const key of ["model", "effort"] as const)
		if (words[key] != null)
			chosen[key] = words[key] === DEFAULT ? undefined : words[key];
	if (words.ultracode != null) chosen.ultracode = words.ultracode || undefined;
	if (words.account != null)
		chosen.accountSelection =
			words.account === DEFAULT
				? undefined
				: await accountOf(client, presetOf(config), words.account);
	return chosen;
}

/** Reads "codex, model=MODEL, effort=high, account=Work". */
export function readAgentWords(text: string): AgentWords {
	const words: Record<string, string> = {};
	for (const [index, part] of text.split(",").entries()) {
		const [key = "", ...rest] = part.split("=");
		const name = rest.length ? key.trim() : index === 0 ? "agent" : "";
		if (!["agent", "model", "effort", "account"].includes(name))
			throw new CLIError(
				`"${part.trim()}" does not describe an agent`,
				`Name an agent, ${AGENT_WORDS}`,
			);
		words[name] = (rest.length ? rest.join("=") : key).trim();
	}
	return words;
}
