import type { UsageAccount } from "renderer/hooks/host-service/useHostUsageQuota";
import { isManagedAgent } from "renderer/routes/_authenticated/components/AgentAccounts/utils/visibleQuotaAgents";
import { dedupeLocalAccounts } from "renderer/routes/_authenticated/utils/agentAccounts";
import type { RailUsagePreferences } from "renderer/stores/settings";
import type { PdevUsageAccount } from "renderer/utils/usage/pdevUsageAccount";
import { selectRailUsage } from "./selectRailUsage";

const EMPTY_CLAUDE_LOGIN = "claude:system";

export function selectForkRailAccounts(
	accounts: ReadonlyArray<UsageAccount>,
	showCliOptions = false,
	{
		pdev = null,
		preferences = {},
	}: {
		pdev?: PdevUsageAccount | null;
		preferences?: Partial<RailUsagePreferences>;
	} = {},
) {
	const subscriptions = accounts.filter(
		(account) =>
			account.credentialKind === "subscription" &&
			account.accountKey !== EMPTY_CLAUDE_LOGIN,
	);
	const isolatedAgents = new Set(
		subscriptions
			.filter(
				(account) =>
					account.selection !== null && isManagedAgent(account.agent),
			)
			.map((account) => account.agent),
	);
	const visible = subscriptions.filter(
		(account) =>
			showCliOptions ||
			account.selection !== null ||
			!isolatedAgents.has(account.agent),
	);
	const distinct = dedupeLocalAccounts(visible);
	const ringAccounts = visible.filter(
		(account) => selectRailUsage([account]).length > 0,
	);

	const listed = new Set<string>();
	return selectRailUsage(ringAccounts, pdev, preferences).map((entry) => {
		const { agent } = entry.account;
		const first = !listed.has(agent);
		listed.add(agent);
		return {
			entry: { ...entry, others: [] },
			accounts: first
				? distinct
						.filter((account) => account.agent === agent)
						.sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
				: [],
		};
	});
}
