import type { Turn } from "@superset/chat/protocol";
import {
	accountQuotaState,
	accountQuotaWindows,
} from "@superset/shared/fork-account-usage";
import type { UsageAccount } from "../trpc/router/usage/types";

const MIN_RECOVERY_POLL_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
export const RECOVERY_READ_RETRY_MS = 60_000;
export const RECOVERY_READ_RETRIES = 3;

/** A weekly limit can reset seven days after the failure. */
export function recoveryWindowMs(settings: { resumeAtReset: boolean }) {
	return settings.resumeAtReset ? 8 * DAY_MS : DAY_MS;
}

export function recoveryEmailKey(email: string | null | undefined) {
	const normalized = email?.trim().toLowerCase();
	return normalized ? `email:${normalized}` : undefined;
}

export function recoveryBlockedUntil(
	account: UsageAccount,
	blocked: Map<string, number>,
) {
	const emailKey = recoveryEmailKey(account.email);
	return Math.max(
		blocked.get(account.accountKey) ?? 0,
		(emailKey && blocked.get(emailKey)) || 0,
	);
}

// Claude SDK's synthetic usage-limit prefixes, accepted only on a failed
// session/prompt round trip, never from model output or a tool's stderr.
export function isClaudeQuotaFailure(message: string): boolean {
	return /^(?:session\/prompt: )?(?:Internal error: )?(?:You've (?:hit|reached) your .*(?:limit|usage)|You're out of (?:usage credits|extra usage)|Your org is out of usage)/.test(
		message,
	);
}

// When the limit hits mid-turn, the Claude ACP adapter ends the turn as
// completed and sends the notice as the last agent message. Only a message that
// is exactly that notice counts.
export function isClaudeQuotaMessage(text: string): boolean {
	return /^(?:You've (?:hit|reached) your [\w -]{0,40}limit(?: · resets [^\n]{1,60})?|You're out of (?:usage credits|extra usage)[^\n]{0,80}|Your org is out of usage[^\n]{0,80})$/.test(
		text.trim(),
	);
}

export function isAccountQuotaFailure(
	agent: string,
	error: Turn["error"],
): boolean {
	if (agent === "claude")
		return (
			error?.kind === "usage_limit" ||
			isClaudeQuotaFailure(error?.message ?? "")
		);
	if (agent !== "codex") return false;
	if (error?.providerCode !== undefined)
		return error.providerCode === "usageLimitExceeded";
	return /^(?:session\/prompt: )?(?:Internal error: )?You['’]ve hit your usage limit(?:[., ]|$)/.test(
		error?.message ?? "",
	);
}

type CandidateArguments = [
	accounts: UsageAccount[],
	current: string | null,
	model: string | undefined,
	blocked: Map<string, number>,
	now?: number,
	agent?: "claude" | "codex",
	currentEmail?: string,
];

function otherAccounts(
	...[
		accounts,
		current,
		,
		blocked,
		now = Date.now(),
		agent = "claude",
		currentEmail,
	]: CandidateArguments
) {
	const source = accounts.find(
		(a) =>
			a.agent === agent &&
			a.selection === current &&
			a.credentialKind === "subscription",
	);
	const sourceEmail = recoveryEmailKey(currentEmail ?? source?.email);
	return accounts.filter(
		(a) =>
			a.agent === agent &&
			a.selection !== null &&
			a.selection !== current &&
			a.credentialKind === "subscription" &&
			(!sourceEmail || recoveryEmailKey(a.email) !== sourceEmail) &&
			recoveryBlockedUntil(a, blocked) <= now,
	);
}

export function suggestedRecoveryAccount(...args: CandidateArguments) {
	const [, , model, , now = Date.now()] = args;
	return otherAccounts(...args)
		.filter((a) => accountQuotaState(a, model, now).reason === "ready")
		.sort(
			(a, b) =>
				(accountQuotaState(b, model, now).remaining ?? 0) -
				(accountQuotaState(a, model, now).remaining ?? 0),
		)[0];
}

/** Another account could have quota, but its last read failed or is old. A token never shows its quota. */
export function hasUnreadRecoveryAccount(...args: CandidateArguments) {
	const [accounts, , model, , now = Date.now()] = args;
	if (!accounts.length) return true;
	return otherAccounts(...args).some((account) => {
		if (account.status === "signed_out" || account.localSetupToken)
			return false;
		const { reason } = accountQuotaState(account, model, now);
		return reason === "stale" || reason === "unknown";
	});
}

export function recoveryResetAt(
	account: UsageAccount | undefined,
	now = Date.now(),
	model?: string,
) {
	const resets =
		(account ? accountQuotaWindows(account, model) : [])
			.filter(
				(w) => w.usedPercent >= 100 && w.resetsAt && w.resetsAt.getTime() > now,
			)
			.map((w) => w.resetsAt?.getTime() ?? now) ?? [];
	return resets.length ? Math.max(...resets) : now + MIN_RECOVERY_POLL_MS;
}

export function nextRecoveryCheckAt(
	accounts: UsageAccount[],
	blocked: Map<string, number>,
	now: number,
	model: string | undefined,
) {
	const earliest = now + MIN_RECOVERY_POLL_MS;
	if (!accounts.length) return earliest;
	return Math.min(
		...accounts.map((account) =>
			Math.max(
				earliest,
				recoveryBlockedUntil(account, blocked) ||
					recoveryResetAt(account, now, model),
				account.retryAt?.getTime() || 0,
			),
		),
	);
}
