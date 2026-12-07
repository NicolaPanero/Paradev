import { expect, test } from "bun:test";
import type {
	DashboardSidebarProject,
	DashboardSidebarSection,
	DashboardSidebarWorkspace,
} from "../../types";
import { splitForkPrivateHostSidebar } from "./splitForkPrivateHostSidebar";

const workspace = (id: string, hostId: string) =>
	({ id, hostId }) as DashboardSidebarWorkspace;
const project = (id: string, workspaces: DashboardSidebarWorkspace[]) =>
	({
		id,
		children: workspaces.map((w) => ({ type: "workspace", workspace: w })),
	}) as DashboardSidebarProject;
const host = { hostId: "vm", name: "vm", url: "https://vm", isOnline: true };

test("moves projects and sessions that live only on the private host", () => {
	const local = project("local", [workspace("a", "mac")]);
	const mixed = project("mixed", [workspace("b", "mac"), workspace("c", "vm")]);
	const remote = project("remote", [workspace("d", "vm")]);
	const empty = project("empty", []);
	const split = splitForkPrivateHostSidebar(
		{
			groups: [local, mixed, remote, empty],
			sessionWorkspaces: [workspace("s1", "mac"), workspace("s2", "vm")],
			sessionChildren: [
				{ type: "workspace", workspace: workspace("s1", "mac") },
				{
					type: "section",
					section: {
						id: "f",
						workspaces: [workspace("s3", "mac"), workspace("s2", "vm")],
					} as DashboardSidebarSection,
				},
			],
		},
		host,
		new Set(["empty"]),
	);
	expect(split.groups.map((g) => g.id)).toEqual(["local", "mixed"]);
	expect(split.forkPrivateHost?.projects.map((g) => g.id)).toEqual([
		"remote",
		"empty",
	]);
	expect(split.sessionWorkspaces.map((w) => w.id)).toEqual(["s1"]);
	expect(split.forkPrivateHost?.sessions.map((w) => w.id)).toEqual(["s2"]);
	const folder = split.sessionChildren[1];
	expect(
		folder?.type === "section"
			? folder.section.workspaces.map((w) => w.id)
			: null,
	).toEqual(["s3"]);
});

test("changes nothing without a private host", () => {
	const data = { groups: [], sessionWorkspaces: [], sessionChildren: [] };
	expect(
		splitForkPrivateHostSidebar(data, null, new Set()).forkPrivateHost,
	).toBeNull();
});
