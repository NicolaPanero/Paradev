import type {
	DashboardSidebarProject,
	DashboardSidebarProjectChild,
	DashboardSidebarWorkspace,
} from "../../types";

export interface ForkPrivateHostSidebar {
	hostId: string;
	name: string;
	url: string;
	isOnline: boolean;
	projects: DashboardSidebarProject[];
	sessions: DashboardSidebarWorkspace[];
}

interface SidebarData {
	groups: DashboardSidebarProject[];
	sessionWorkspaces: DashboardSidebarWorkspace[];
	sessionChildren: DashboardSidebarProjectChild[];
}

function childWorkspaces(children: DashboardSidebarProjectChild[]) {
	return children.flatMap((child) =>
		child.type === "workspace" ? [child.workspace] : child.section.workspaces,
	);
}

export function splitForkPrivateHostSidebar<T extends SidebarData>(
	data: T,
	host: Omit<ForkPrivateHostSidebar, "projects" | "sessions"> | null,
	privateProjectIds: ReadonlySet<string>,
): T & { forkPrivateHost: ForkPrivateHostSidebar | null } {
	if (!host) return { ...data, forkPrivateHost: null };
	const onHost = (workspace: DashboardSidebarWorkspace) =>
		workspace.hostId === host.hostId;
	const isPrivate = (project: DashboardSidebarProject) => {
		const workspaces = childWorkspaces(project.children);
		return workspaces.length > 0
			? workspaces.every(onHost)
			: privateProjectIds.has(project.id);
	};
	const sessionChildren = data.sessionChildren.flatMap(
		(child): DashboardSidebarProjectChild[] => {
			if (child.type === "workspace")
				return onHost(child.workspace) ? [] : [child];
			const workspaces = child.section.workspaces.filter(
				(workspace) => !onHost(workspace),
			);
			return workspaces.length === child.section.workspaces.length
				? [child]
				: [{ type: "section", section: { ...child.section, workspaces } }];
		},
	);
	return {
		...data,
		groups: data.groups.filter((project) => !isPrivate(project)),
		sessionWorkspaces: data.sessionWorkspaces.filter(
			(workspace) => !onHost(workspace),
		),
		sessionChildren,
		forkPrivateHost: {
			...host,
			projects: data.groups.filter(isPrivate),
			sessions: data.sessionWorkspaces.filter(onHost),
		},
	};
}
