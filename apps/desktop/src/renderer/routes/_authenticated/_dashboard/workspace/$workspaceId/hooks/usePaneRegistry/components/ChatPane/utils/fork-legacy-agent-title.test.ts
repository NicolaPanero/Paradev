import { expect, test } from "bun:test";
import { createWorkspaceStore, type RendererContext } from "@superset/panes";
import type {
	ChatPaneData,
	PaneViewerData,
} from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/types";
import { clearForkLegacyAgentTitle } from "./fork-legacy-agent-title";

test.each([
	["Review the release", "Review the release"],
	["Custom Claude", undefined],
])("changing agents handles the old pane title %s", (title, expected) => {
	const store = createWorkspaceStore<PaneViewerData>();
	store.getState().addTab({
		panes: [
			{
				id: "chat",
				kind: "chat-v3",
				titleOverride: title,
				data: {
					terminalId: "terminal",
					sessionId: null,
					agent: { id: "claude" },
					agentLabel: "Custom Claude",
				} satisfies ChatPaneData,
			},
		],
	});
	const tab = store.getState().tabs[0];
	const ctx = {
		store,
		tab,
		pane: tab.panes.chat,
	} as RendererContext<PaneViewerData>;

	clearForkLegacyAgentTitle(ctx, "Claude");

	expect(store.getState().getPane("chat")?.pane.titleOverride).toBe(expected);
});
