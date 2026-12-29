import { selectProjectsToPlace } from "../usePlaceProjectsInSidebar/selectProjectsToPlace";
import {
	selectWorktreesToPlace,
	type WorkspaceForPlacement,
} from "../usePlaceWorktreesInSidebar/selectWorktreesToPlace";

/**
 * A paired private host belongs to the person who paired it, so its projects
 * and workspaces are placed like this device's, but only from live answers.
 */
export function selectPrivateHostPlacements(input: {
	hostId: string | null;
	projects: readonly { projectKey: string; hostIds: readonly string[] }[];
	placedProjectIds: ReadonlySet<string>;
	workspaces: readonly WorkspaceForPlacement[];
	placedWorkspaceIds: ReadonlySet<string>;
}) {
	const { hostId } = input;
	if (!hostId) return { projectIds: [], workspaces: [] };
	return {
		projectIds: selectProjectsToPlace(
			input.projects,
			input.placedProjectIds,
			hostId,
		),
		workspaces: selectWorktreesToPlace(
			input.workspaces.filter(
				(workspace) => workspace.hostId === hostId && workspace.hostReachable,
			),
			input.placedWorkspaceIds,
			{ machineId: hostId, onlineHostIds: new Set(), currentUserId: null },
		),
	};
}
