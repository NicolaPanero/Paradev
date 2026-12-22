import { Trans } from "@lingui/react/macro";
import { formatDateTime } from "@superset/i18n/format";
import type { ReactNode } from "react";

export interface ForkRecoveryState {
	phase?: string;
	reason?: string;
	nextCheckAt?: number;
	accountLabel?: string;
}

const STOP_REASONS: Record<string, ReactNode> = {
	no_account: <Trans>No other account has quota, so the chat stopped.</Trans>,
	too_late: (
		<Trans>The reset is more than eight days away, so the chat stopped.</Trans>
	),
	attempts: (
		<Trans>
			The chat already continued four times without finishing, so it stopped.
		</Trans>
	),
	account_changed: (
		<Trans>The chat's account changed while it waited, so it stopped.</Trans>
	),
	failed: (
		<Trans>
			The chat could not continue automatically. Send a message to try again.
		</Trans>
	),
};

/** What the automatic continuation of a chat is doing, or why it gave up. */
export function ForkRecoveryStatus({
	state,
	className,
}: {
	state: ForkRecoveryState | undefined;
	className?: string;
}) {
	const nextCheck =
		state?.nextCheckAt === undefined
			? null
			: formatDateTime(state.nextCheckAt, {
					weekday: "short",
					hour: "numeric",
					minute: "2-digit",
				});
	const text =
		state?.phase === "waiting" ? (
			nextCheck ? (
				<Trans>
					Waiting for quota. Next check: {nextCheck}. Stop cancels automatic
					continuation.
				</Trans>
			) : (
				<Trans>Waiting for quota. Stop cancels automatic continuation.</Trans>
			)
		) : state?.phase === "switching" ? (
			<Trans>Continuing on {state.accountLabel}…</Trans>
		) : state?.phase === "stopped" ? (
			STOP_REASONS[state.reason ?? ""]
		) : null;
	return text ? <output className={className}>{text}</output> : null;
}
