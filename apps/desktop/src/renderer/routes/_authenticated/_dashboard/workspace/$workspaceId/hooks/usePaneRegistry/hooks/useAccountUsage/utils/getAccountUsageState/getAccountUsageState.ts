import {
	accountQuotaState,
	accountQuotaWithResets,
} from "@superset/shared/fork-account-usage";
import type { UsageAccount } from "renderer/hooks/host-service/useHostUsageQuota";
import { sessionAgentAccount } from "renderer/routes/_authenticated/utils/agentAccounts";

interface Identity {
	source?: "environment" | "profile";
	email?: string;
	agent: "claude" | "codex";
	selection: string | null;
	credentialKind: "subscription" | "api_key";
}
export function getAccountUsageState({
	supported,
	identity,
	accounts,
	logins,
	loading,
	failed,
	now,
}: {
	supported: boolean;
	identity: Identity | null | undefined;
	accounts: UsageAccount[];
	/** The local logins before dedupe. */
	logins: readonly UsageAccount[];
	loading: boolean;
	failed: boolean;
	now: number;
}) {
	const readableLogins = logins.filter((login) => login.status === "ok");
	const account =
		identity && identity.source !== "environment"
			? (sessionAgentAccount(readableLogins, identity) ??
				sessionAgentAccount(accounts, identity, logins))
			: undefined;
	const windows =
		(account
			? accountQuotaWithResets(account, now)
			: undefined
		)?.windows.filter(
			(w) => Number.isFinite(w.usedPercent) && w.usedPercent >= 0,
		) ?? [];
	const generalWindows = windows.filter((w) =>
		["five_hour", "seven_day", "primary", "secondary"].includes(w.id),
	);
	const tightest = generalWindows.reduce<(typeof windows)[number] | undefined>(
		(a, b) => (!a || b.usedPercent > a.usedPercent ? b : a),
		undefined,
	);
	const stale =
		account &&
		(failed ||
			accountQuotaState(account, undefined, now, "display").reason === "stale");
	const state = !supported
		? "unavailable"
		: loading
			? "loading"
			: !identity
				? "unverified"
				: identity.credentialKind === "api_key"
					? "api"
					: !account || !tightest || account.status === "signed_out"
						? "unavailable"
						: stale
							? "stale"
							: "ready";
	return { account, tightest, state };
}
