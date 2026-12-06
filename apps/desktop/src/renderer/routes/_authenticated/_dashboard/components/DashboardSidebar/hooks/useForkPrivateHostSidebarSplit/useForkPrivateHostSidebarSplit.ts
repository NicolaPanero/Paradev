import { useMemo } from "react";
import { useForkPrivateHost } from "renderer/hooks/fork-private-host";
import { useHostProjects } from "renderer/hooks/host-projects/useHostProjects";
import type {
	DashboardSidebarProject,
	DashboardSidebarProjectChild,
	DashboardSidebarWorkspace,
} from "../../types";
import { splitForkPrivateHostSidebar } from "./splitForkPrivateHostSidebar";

export function useForkPrivateHostSidebarSplit<
	T extends {
		groups: DashboardSidebarProject[];
		sessionWorkspaces: DashboardSidebarWorkspace[];
		sessionChildren: DashboardSidebarProjectChild[];
	},
>(data: T) {
	const privateHost = useForkPrivateHost();
	const { projects } = useHostProjects();
	const hostId = privateHost?.machineId ?? null;
	const privateProjectIds = useMemo(
		() =>
			new Set(
				hostId
					? projects
							.filter(
								(project) =>
									project.hostIds.length > 0 &&
									project.hostIds.every((id) => id === hostId),
							)
							.map((project) => project.id)
					: [],
			),
		[projects, hostId],
	);
	const host = useMemo(
		() =>
			privateHost
				? {
						hostId: privateHost.machineId,
						name: privateHost.name.split(/[.:]/)[0] || privateHost.name,
						url: privateHost.privateUrl,
						isOnline: privateHost.isOnline,
					}
				: null,
		[privateHost],
	);
	const { groups, sessionWorkspaces, sessionChildren } = data;
	const split = useMemo(
		() =>
			splitForkPrivateHostSidebar(
				{ groups, sessionWorkspaces, sessionChildren },
				host,
				privateProjectIds,
			),
		[groups, sessionWorkspaces, sessionChildren, host, privateProjectIds],
	);
	return { ...data, ...split };
}
