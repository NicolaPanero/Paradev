import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { i18n } from "@superset/i18n";
import { errorMessage } from "@superset/i18n/errors";

const TEXT: Record<string, MessageDescriptor> = {
	account_selection_unavailable: msg({ message: "Choose an account" }),
	account_reconnect_required: msg({ message: "Reconnect account" }),
};

export function forkFlowErrorText(error: unknown): string {
	const text = errorMessage(error);
	const known = TEXT[text];
	return known ? i18n._(known) : text;
}
