import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { i18n } from "@superset/i18n";

const TEXT: Record<string, MessageDescriptor> = {
	account_selection_unavailable: msg({
		message: "This account is no longer on this computer.",
	}),
	account_switch_in_progress: msg({
		message: "The chat is already moving to another account.",
	}),
	chat_account_source_changed: msg({
		message: "The chat changed in the meantime. Try again.",
	}),
	chat_account_bootstrap_timeout: msg({
		message:
			"The agent did not start in time on that account. The chat is back on the previous one.",
	}),
	chat_account_bootstrap_failed: msg({
		message:
			"The agent did not start on that account. The chat is back on the previous one.",
	}),
	chat_account_resume_mismatch: msg({
		message:
			"That account could not open this conversation. The chat is back on the previous one.",
	}),
	chat_account_recovery_failed: msg({
		message:
			"The agent did not start on either account. Your queued messages are kept; resume the chat to send them.",
	}),
	chat_account_stop_unconfirmed: msg({
		message: "The agent did not stop, so the chat did not move.",
	}),
	session_history_conflict: msg({
		message: "That account holds a different copy of this conversation.",
	}),
	session_not_found: msg({
		message: "The conversation was not found on this computer.",
	}),
};

/** The host names a failed switch with a code; anything else is shown as it is. */
export function forkSwitchErrorText(error: string): string {
	const known = TEXT[error];
	return known ? i18n._(known) : error;
}
