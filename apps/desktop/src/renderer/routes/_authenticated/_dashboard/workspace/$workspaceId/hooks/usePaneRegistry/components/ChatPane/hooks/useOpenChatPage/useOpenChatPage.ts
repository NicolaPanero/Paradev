import type { RendererContext } from "@superset/panes";
import { useCallback } from "react";
import { useUrlLinkAction } from "renderer/lib/clickPolicy";
import { useRightPaneLinkTarget } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/providers/RightPaneLinkTargetProvider";
import type { PaneViewerData } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/types";
import { runUrlLinkAction } from "../../../../utils/runTerminalLinkAction";
import type { OpenPage } from "../../../ChatSession/providers/ChatPaneActionsProvider";
import { forkChatWebLinkAction } from "../../fork-chat-web-link-action";

export function useOpenChatPage(
	store: RendererContext<PaneViewerData>["store"],
): OpenPage {
	const getUrlAction = useUrlLinkAction("2-tier");
	const rightPane = useRightPaneLinkTarget();
	return useCallback(
		(url, event) => {
			runUrlLinkAction(
				{ store, rightPane },
				url,
				forkChatWebLinkAction(event, url, getUrlAction),
			);
		},
		[getUrlAction, store, rightPane],
	);
}
