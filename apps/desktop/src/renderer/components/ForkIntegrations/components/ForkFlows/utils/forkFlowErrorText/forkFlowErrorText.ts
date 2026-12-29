import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { i18n } from "@superset/i18n";

const TEXT: Record<string, MessageDescriptor> = {
	account_selection_unavailable: msg({ message: "Choose an account" }),
	account_reconnect_required: msg({ message: "Reconnect account" }),
};

export function forkFlowErrorText(error: string): string {
	const known = TEXT[error];
	return known ? i18n._(known) : error;
}
