import type { RendererContext } from "@superset/panes";
import type {
	ChatPaneData,
	PaneViewerData,
} from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/types";

export function clearForkLegacyAgentTitle(
	ctx: RendererContext<PaneViewerData>,
	agentLabel?: string,
): void {
	const state = ctx.store.getState();
	const current = state.getPane(ctx.pane.id);
	if (!current || current.pane.kind !== "chat-v3") return;
	const { titleOverride } = current.pane;
	const data = current.pane.data as ChatPaneData;
	if (
		!titleOverride ||
		(titleOverride !== agentLabel && titleOverride !== data.agentLabel)
	)
		return;
	state.setPaneTitleOverride({
		tabId: current.tabId,
		paneId: current.pane.id,
		titleOverride: undefined,
	});
}
