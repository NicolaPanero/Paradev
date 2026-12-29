import type { RendererContext } from "@superset/panes";
import { useTerminalAgentBinding } from "renderer/hooks/host-service/useTerminalAgentBindings";
import { useForkCliOptions } from "renderer/stores/fork-cli-options";
import type {
	PaneViewerData,
	TerminalPaneData,
} from "../../../../../../../../types";
import type {
	CreateNewAgentSession,
	OpenAgentChat,
} from "../../../../../../../useAgentSessionLauncher/useAgentSessionLauncher";
import type { AgentSurfaceSwitch } from "../../../../../AgentTerminalPane/hooks/useAgentSurfaceSwitch";
import { TerminalNativeHandoffMenu } from "../TerminalNativeHandoffMenu";
import { ForkTerminalChatButton } from "./components/ForkTerminalChatButton";

export interface ForkHandoffMenusProps {
	ctx: RendererContext<PaneViewerData>;
	paneData: TerminalPaneData;
	switchSurface: AgentSurfaceSwitch["switchSurface"];
	openAgentChat: OpenAgentChat;
	createNewAgentSession: CreateNewAgentSession;
}

/** The fork's native handoff control for agent terminals. */
export function ForkHandoffMenus({
	workspaceId,
	terminalId,
	fork,
}: {
	workspaceId: string;
	terminalId: string;
	fork: ForkHandoffMenusProps;
}) {
	const binding = useTerminalAgentBinding(workspaceId, terminalId);
	const advanced = useForkCliOptions();
	if (fork.paneData.agentSurface === "acp") return null;
	return (
		<>
			<ForkTerminalChatButton
				automatic={!advanced}
				binding={binding}
				onSwitch={(source) =>
					fork.switchSurface(
						fork.ctx,
						"acp",
						{
							id: source.agentId,
							sessionId: source.agentSessionId,
							terminalId,
						},
						source,
					)
				}
			/>
			<TerminalNativeHandoffMenu
				workspaceId={workspaceId}
				terminalId={terminalId}
				onCreateNewAgentSession={fork.createNewAgentSession}
			/>
		</>
	);
}
