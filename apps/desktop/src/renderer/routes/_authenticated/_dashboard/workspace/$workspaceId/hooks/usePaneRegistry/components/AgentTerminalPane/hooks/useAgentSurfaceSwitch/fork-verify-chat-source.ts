import { i18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type { RendererContext } from "@superset/panes";
import {
	canResumeTerminalChat,
	type ForkChatSource,
} from "@superset/shared/fork-terminal-chat";
import type { workspaceTrpc } from "@superset/workspace-client";
import type { PaneViewerData, TerminalPaneData } from "../../../../../../types";

export async function verifyForkChatSource(
	host: ReturnType<typeof workspaceTrpc.useUtils>["client"],
	workspaceId: string,
	ctx: RendererContext<PaneViewerData>,
	source: ForkChatSource,
) {
	const { terminalId } = ctx.pane.data as TerminalPaneData;
	const bindings = await host.terminalAgents.listByWorkspace.query({
		workspaceId,
	});
	const pane = ctx.store.getState().tabs.find((tab) => tab.id === ctx.tab.id)
		?.panes[ctx.pane.id];
	if (
		pane?.kind !== "terminal" ||
		(pane.data as TerminalPaneData).terminalId !== terminalId
	)
		return false;
	const binding = bindings.find((row) => row.terminalId === terminalId);
	if (!canResumeTerminalChat(binding, source)) {
		throw new Error(
			i18n._(
				msg({ message: "Wait for the agent to finish before handing off." }),
			),
		);
	}
	return true;
}
