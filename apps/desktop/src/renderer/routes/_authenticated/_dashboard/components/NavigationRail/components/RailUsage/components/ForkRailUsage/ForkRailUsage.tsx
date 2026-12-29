import type { UsageAccount } from "renderer/hooks/host-service/useHostUsageQuota";
import {
	useForkCliOptions,
	useForkProFeatures,
} from "renderer/stores/fork-cli-options";
import type { RailUsagePreferences } from "renderer/stores/settings";
import type { PdevUsageAccount } from "renderer/utils/usage/pdevUsageAccount";
import { selectForkRailAccounts } from "../../utils/fork-select-rail-accounts";
import { RailUsageRing } from "../RailUsageRing";
import { ForkRailUsageAccounts } from "./components/ForkRailUsageAccounts";

export function ForkRailUsage({
	accounts,
	pdev,
	preferences,
	hostUrl,
	onOpen,
}: {
	accounts: ReadonlyArray<UsageAccount>;
	pdev: PdevUsageAccount | null;
	preferences: RailUsagePreferences;
	hostUrl: string | null;
	onOpen: (account: UsageAccount | PdevUsageAccount) => void;
}) {
	const showCliOptions = useForkCliOptions();
	const showProFeatures = useForkProFeatures();
	return selectForkRailAccounts(accounts, showCliOptions, {
		pdev: showProFeatures ? pdev : null,
		preferences,
	}).map((group) =>
		group.accounts.length > 1 ? (
			<ForkRailUsageAccounts
				key={group.entry.account.accountKey}
				entry={group.entry}
				accounts={group.accounts}
				hostUrl={hostUrl}
				onOpen={onOpen}
			/>
		) : (
			<RailUsageRing
				key={group.entry.account.accountKey}
				entry={group.entry}
				onOpen={() => onOpen(group.entry.account)}
			/>
		),
	);
}
