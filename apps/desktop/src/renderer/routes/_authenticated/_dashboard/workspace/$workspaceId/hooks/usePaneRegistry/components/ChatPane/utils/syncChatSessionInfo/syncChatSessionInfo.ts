import type { RendererContext } from "@superset/panes";
import type {
	ChatPaneData,
	PaneViewerData,
} from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/types";
import type { SessionInfo } from "../../components/AcpChatPane/utils/sessionInfoFromState";
import { clearForkLegacyAgentTitle } from "../fork-legacy-agent-title";
import { sessionInfoPaneData } from "../sessionInfoPaneData";

export function syncChatSessionInfo(
	ctx: RendererContext<PaneViewerData>,
	info: SessionInfo,
	agentLabel?: string,
): ChatPaneData | null {
	const state = ctx.store.getState();
	const current = state.getPane(ctx.pane.id);
	if (!current || current.pane.kind !== "chat-v3") return null;
	const data = current.pane.data as ChatPaneData;
	const next = sessionInfoPaneData(data, {
		...info,
		title: info.title?.trim() || undefined,
	});
	if (next) state.setPaneData({ paneId: current.pane.id, data: next });
	if ((next ?? data).chatTitle) clearForkLegacyAgentTitle(ctx, agentLabel);
	return next;
}
