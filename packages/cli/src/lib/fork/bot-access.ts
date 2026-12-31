import type { ForkBot } from "@superset/shared/fork-integrations";
import type { HostServiceClient } from "../host-target";
import { type AccountLabels, presetOf } from "./agent-choice";
import type { HostLists } from "./host-lists";

/** What only the user can do, before a bot in a sandbox can use its Claude accounts. */
export async function botAccess(
	client: HostServiceClient,
	{ agents }: Pick<HostLists, "agents">,
	accounts: AccountLabels,
	bot: Pick<ForkBot, "name" | "profile" | "agent" | "worker">,
): Promise<string[]> {
	if (bot.profile === "full") return [];
	const todo = [bot.agent, bot.worker].map(async (chosen) => {
		const config = agents.find(({ id }) => id === chosen?.agent);
		if (!chosen || !config || presetOf(config) !== "claude") return [];
		const { environmentOverride, defaultSelection } =
			await client.usage.launchAccount.query({
				agent: config.id,
				isolated: true,
			});
		if (environmentOverride && !chosen.accountSelection) return [];
		const account = chosen.accountSelection ?? defaultSelection ?? null;
		const { state } = await client.forkTasks.botClaudeAccess.query({ account });
		const name = `Claude account ${accounts.get(account ?? "") ?? "of the CLI"}`;
		const place = `Bots > ${bot.name} > Edit`;
		if (state === "needed")
			return [
				`Authorize the ${name} for protected bots, only once: ${place} > Authorize. The bot cannot work before that.`,
			];
		if (state === "signed_out")
			return [`Sign in again to the ${name}, or choose another one: ${place}.`];
		return state === "api_key"
			? [`Choose another account: the ${name} has API billing. ${place}.`]
			: [];
	});
	return [...new Set((await Promise.all(todo)).flat())];
}
