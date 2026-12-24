import type { LinkAction, ModifierEvent } from "renderer/lib/clickPolicy";
import type { UrlLinkAction } from "renderer/lib/clickPolicy/policies/useUrlLinkAction";

export function forkChatWebLinkAction(
	event: ModifierEvent,
	url: string,
	getUrlAction: UrlLinkAction,
	chosen?: LinkAction,
): LinkAction {
	return (
		chosen ??
		(event.metaKey || event.ctrlKey
			? "external"
			: (getUrlAction(event, url) ?? "pane"))
	);
}
