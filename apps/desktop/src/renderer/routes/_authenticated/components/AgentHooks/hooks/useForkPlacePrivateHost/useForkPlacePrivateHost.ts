import { useLiveQuery } from "@tanstack/react-db";
import { useEffect } from "react";
import { useForkPrivateHost } from "renderer/hooks/fork-private-host";
import { useHostProjects } from "renderer/hooks/host-projects/useHostProjects";
import { useDashboardSidebarState } from "renderer/routes/_authenticated/hooks/useDashboardSidebarState";
import { useCollections } from "renderer/routes/_authenticated/providers/CollectionsProvider";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { selectPrivateHostPlacements } from "./selectPrivateHostPlacements";

export function useForkPlacePrivateHost(): void {
	const collections = useCollections();
	const privateHost = useForkPrivateHost();
	const hostId = privateHost?.isOnline ? privateHost.machineId : null;
	const { ensureProjectInSidebar, ensureWorkspaceInSidebar } =
		useDashboardSidebarState();
	const { projects, isReady: projectsReady } = useHostProjects();
	const { workspaces, isReady: workspacesReady } = useHostWorkspaces();
	const { data: projectRows = [], isReady: projectRowsReady } = useLiveQuery(
		(query) =>
			query
				.from({ row: collections.sidebarProjects })
				.select(({ row }) => ({ projectId: row.projectId })),
		[collections],
	);
	const { data: workspaceRows = [], isReady: workspaceRowsReady } =
		useLiveQuery(
			(query) =>
				query
					.from({ state: collections.workspaceLocalState })
					.select(({ state }) => ({ workspaceId: state.workspaceId })),
			[collections],
		);

	useEffect(() => {
		if (
			!hostId ||
			!projectsReady ||
			!workspacesReady ||
			!projectRowsReady ||
			!workspaceRowsReady
		)
			return;
		const placements = selectPrivateHostPlacements({
			hostId,
			projects,
			placedProjectIds: new Set(projectRows.map((row) => row.projectId)),
			workspaces: workspaces.map((workspace) => ({
				id: workspace.id,
				projectId: workspace.projectId,
				type: workspace.type,
				hostId: workspace.hostId,
				hostReachable: workspace.hostReachable,
				createdByUserId: workspace.createdByUserId ?? null,
			})),
			placedWorkspaceIds: new Set(workspaceRows.map((row) => row.workspaceId)),
		});
		for (const projectId of placements.projectIds)
			ensureProjectInSidebar(projectId);
		for (const workspace of placements.workspaces)
			ensureWorkspaceInSidebar(workspace.id, workspace.projectId, {
				revealProject: false,
			});
	}, [
		ensureProjectInSidebar,
		ensureWorkspaceInSidebar,
		hostId,
		projectRows,
		projectRowsReady,
		projects,
		projectsReady,
		workspaceRows,
		workspaceRowsReady,
		workspaces,
		workspacesReady,
	]);
}
