import { Trans } from "@lingui/react/macro";
import {
	formatCurrency,
	formatDate,
	formatNumber,
} from "@superset/i18n/format";
import {
	accountQuotaState,
	accountQuotaWindows,
	accountQuotaWithResets,
} from "@superset/shared/fork-account-usage";
import { ForkUsageStatus } from "renderer/components/ForkUsageStatus";
import type { UsageAccount } from "renderer/hooks/host-service/useHostUsageQuota";
import { UsageWindowChip } from "./components/UsageWindowChip";
import { UsageWindowRow } from "./components/UsageWindowRow";

const GENERAL_WINDOW_IDS = new Set([
	"five_hour",
	"seven_day",
	"primary",
	"secondary",
]);
const COMPACT_WINDOW_LIMIT = 2;

export function ForkUsageSummary({
	account,
	model,
	compact = false,
	hideStatus = false,
	hideUsedLabel = false,
	hideUpdatedAt = false,
}: {
	account?: UsageAccount;
	model?: string;
	compact?: boolean;
	/** The status is shown elsewhere, such as a chip beside the account name. */
	hideStatus?: boolean;
	/** The surrounding text already says the values are used quota. */
	hideUsedLabel?: boolean;
	hideUpdatedAt?: boolean;
}) {
	const state = accountQuotaState(account, model, undefined, "display");
	const shown = account && accountQuotaWithResets(account);
	const showsWindows =
		!!account &&
		account.status !== "signed_out" &&
		state.reason !== "api" &&
		state.reason !== "unknown";
	const dimmed = state.reason === "stale";
	if (compact) {
		const modelWindows = shown ? accountQuotaWindows(shown, model) : [];
		const general = modelWindows.filter((window) =>
			GENERAL_WINDOW_IDS.has(window.id),
		);
		const chips = (general.length ? general : modelWindows).slice(
			0,
			COMPACT_WINDOW_LIMIT,
		);
		return (
			<span className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
				{!hideStatus && <ForkUsageStatus account={account} model={model} />}
				{showsWindows &&
					chips.map((window) => (
						<UsageWindowChip
							key={window.id}
							window={window}
							dimmed={dimmed}
							hideUsedLabel={hideUsedLabel}
						/>
					))}
			</span>
		);
	}
	const nextCheck =
		account?.retryAt && account.retryAt > new Date()
			? formatDate(account.retryAt, { hour: "numeric", minute: "2-digit" })
			: null;
	const date =
		account && !hideUpdatedAt
			? formatDate(account.fetchedAt, {
					month: "short",
					day: "numeric",
					hour: "numeric",
					minute: "2-digit",
				})
			: null;
	return (
		<div className="space-y-2 text-xs">
			{!hideStatus && (
				<div>
					<ForkUsageStatus account={account} model={model} />
				</div>
			)}
			{showsWindows &&
				shown?.windows.map((window) => (
					<UsageWindowRow key={window.id} window={window} dimmed={dimmed} />
				))}
			{account?.creditsBalance !== null &&
				account?.creditsBalance !== undefined && (
					<div className="text-muted-foreground">
						<Trans>Credits</Trans> · {formatNumber(account.creditsBalance)}
					</div>
				)}
			{account?.extraUsage && (
				<div className="text-muted-foreground">
					<Trans>Extra usage</Trans> ·{" "}
					{formatCurrency(account.extraUsage.usedCents / 100)} /{" "}
					{formatCurrency(account.extraUsage.limitCents / 100)}
				</div>
			)}
			{date && (
				<div className="text-[10px] text-muted-foreground">
					<Trans>Updated {date}</Trans>
				</div>
			)}
			{nextCheck && (
				<div className="text-[10px] text-muted-foreground">
					<Trans>
						The provider limits how often quota is read. Next check at{" "}
						{nextCheck}.
					</Trans>
				</div>
			)}
		</div>
	);
}
