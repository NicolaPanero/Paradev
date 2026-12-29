import { expect, test } from "bun:test";
import { selectPrivateHostPlacements } from "./selectPrivateHostPlacements";

const HOST = "private-host";
const workspace = {
	projectId: "p",
	type: "local" as const,
	hostId: HOST,
	hostReachable: true,
	createdByUserId: null,
};

test("a live private host places its projects and workspaces once", () => {
	expect(
		selectPrivateHostPlacements({
			hostId: HOST,
			projects: [
				{ projectKey: "p", hostIds: [HOST] },
				{ projectKey: "placed", hostIds: [HOST] },
				{ projectKey: "remote", hostIds: ["relay-host"] },
			],
			placedProjectIds: new Set(["placed"]),
			workspaces: [
				{ ...workspace, id: "phone" },
				{ ...workspace, id: "placed" },
				{ ...workspace, id: "stale", hostReachable: false },
				{ ...workspace, id: "relay", hostId: "relay-host" },
			],
			placedWorkspaceIds: new Set(["placed"]),
		}),
	).toEqual({
		projectIds: ["p"],
		workspaces: [{ id: "phone", projectId: "p" }],
	});
});

test("nothing is placed while the private host is offline", () => {
	expect(
		selectPrivateHostPlacements({
			hostId: null,
			projects: [{ projectKey: "p", hostIds: [HOST] }],
			placedProjectIds: new Set(),
			workspaces: [{ ...workspace, id: "w" }],
			placedWorkspaceIds: new Set(),
		}),
	).toEqual({ projectIds: [], workspaces: [] });
});
