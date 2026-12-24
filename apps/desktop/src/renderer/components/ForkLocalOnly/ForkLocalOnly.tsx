import { useParams } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { useLocalHostService } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider";

export function useForkIsRemoteWorkspace(workspaceId?: string): boolean {
	const params = useParams({ strict: false }) as { workspaceId?: string };
	const id = workspaceId ?? params.workspaceId;
	const { machineId } = useLocalHostService();
	const { workspaces } = useHostWorkspaces();
	const workspace = id ? workspaces.find((row) => row.id === id) : undefined;
	return Boolean(workspace && machineId && workspace.hostId !== machineId);
}

/** Renders actions that need the files on this computer only in a local workspace. */
export function ForkLocalOnly({
	workspaceId,
	children,
}: {
	workspaceId?: string;
	children: ReactNode;
}) {
	return useForkIsRemoteWorkspace(workspaceId) ? null : children;
}
