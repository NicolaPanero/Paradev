import { accountQuotaState } from "@superset/shared/fork-account-usage";
import { probeAccount } from "../trpc/router/usage/fork-account-probe";
import { isolatedAccountQuota } from "../trpc/router/usage/fork-isolated-accounts";
import { getQuota } from "../trpc/router/usage/fork-quota-cache";
import {
	type SessionAccount,
	validateSessionAccount,
} from "../trpc/router/usage/session-account/session-account";
import type { UsageAccount } from "../trpc/router/usage/types";

const MAX_OTHER_PROBES = 4;

const dependencies = {
	read: async () => isolatedAccountQuota(await getQuota(true)),
	probe: probeAccount,
	validate: validateSessionAccount,
};

const lapsed = (row: UsageAccount) =>
	row.status === "token_stale" || row.status === "token_expired";

/**
 * The quota a stopped chat decides on. A lapsed login reports none until its
 * CLI renews it, so the chat's own login is renewed first and, with `others`,
 * the logins it could move to when none of them is known to have quota.
 */
export async function forkRecoveryQuota(
	agent: "claude" | "codex",
	account: SessionAccount | undefined,
	deps = dependencies,
	others = false,
) {
	const rows = await deps.read();
	if (
		!account ||
		account.agent !== agent ||
		account.credentialKind !== "subscription"
	)
		return rows;
	const logins = rows.filter(
		(row) => row.agent === agent && row.credentialKind === "subscription",
	);
	const own = logins.find((row) => row.selection === account.selection);
	const candidates = logins.filter(
		(row) => row.selection !== null && row.selection !== account.selection,
	);
	const ready = candidates.some(
		(row) => accountQuotaState(row).reason === "ready",
	);
	const renewable = [
		...(own && lapsed(own) ? [own] : []),
		...(others && !ready
			? candidates.filter(lapsed).slice(0, MAX_OTHER_PROBES)
			: []),
	];
	if (!renewable.length || !(await deps.validate(account))) return rows;
	const checked = await Promise.all(
		renewable.map((row) => deps.probe(agent, row.selection).catch(() => null)),
	);
	if (!checked.some((result) => result?.status === "checked")) return rows;
	if (!(await deps.validate(account))) return rows;
	return deps.read();
}
