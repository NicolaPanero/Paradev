import { useForkPrivateHostOf } from "renderer/hooks/fork-private-host-label";
import { useWorkspaceHostTarget } from "renderer/hooks/host-service/useWorkspaceHostUrl";
import { ForkChatHostBadge } from "./components/ForkChatHostBadge";

/** Marks a chat that runs on the private host instead of this computer. */
export function ForkChatHost({ workspaceId }: { workspaceId: string }) {
	const target = useWorkspaceHostTarget(workspaceId);
	const host = useForkPrivateHostOf(
		target.status === "ready" && target.kind === "remote"
			? target.hostId
			: null,
	);
	return host ? (
		<ForkChatHostBadge name={host.name} online={host.online} />
	) : null;
}
