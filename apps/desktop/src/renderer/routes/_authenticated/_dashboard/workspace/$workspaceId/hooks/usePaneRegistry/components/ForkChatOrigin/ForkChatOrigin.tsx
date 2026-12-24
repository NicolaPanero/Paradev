import type { RendererContext } from "@superset/panes";
import type { PaneViewerData } from "../../../../types";
import { ForkChatHost } from "../ForkChatHost";
import { ForkChatOriginBadge } from "./components/ForkChatOriginBadge";
import { useForkChatOrigin } from "./hooks/useForkChatOrigin";

/** Where the chat runs and where a handed-over chat came from, in its pane header. */
export function ForkChatOrigin({
	ctx,
	workspaceId,
}: {
	ctx: RendererContext<PaneViewerData>;
	workspaceId: string;
}) {
	const origin = useForkChatOrigin(ctx, workspaceId);
	return (
		<>
			<ForkChatHost workspaceId={workspaceId} />
			{origin && <ForkChatOriginBadge origin={origin} />}
		</>
	);
}
