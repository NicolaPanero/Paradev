import { homedir } from "node:os";
import { resolve } from "node:path";
import { boolean, CLIError, positional, string } from "@superset/cli-framework";
import type { CliContext } from "../../lib/command";
import { pick } from "../../lib/fork/pick";
import type { HostServiceClient } from "../../lib/host-target";
import { resolveHostClient } from "../../lib/resolve-host-client";
import { currentWorkspaceProjectId } from "../workspaces/create/currentWorkspaceProjectId";

export const folderArg = positional("folder")
	.required()
	.desc("Folder, by its name, path or ID");
export const localOption = {
	local: boolean().desc("The project is on this machine (always the case)"),
};
export const projectOptions = {
	project: string().desc(
		"Project, by name or ID (default: the one of this workspace)",
	),
	...localOption,
};

/** An absolute path, as the user would write it in a shell. */
export const readPath = (path: string) =>
	resolve(path.replace(/^~(?=\/|$)/, homedir()));

export async function openProject(
	ctx: CliContext,
	options: { project?: string | null },
) {
	const client = await resolveHostClient(ctx, {});
	const wanted = options.project ?? (await currentWorkspaceProjectId(client));
	if (!wanted)
		throw new CLIError("No project", "Pass --project with a name or an ID");
	const project = pick(
		await client.project.list.query(),
		wanted,
		"project",
		(item) => [item.name],
	);
	return { client, project };
}
type Project = Awaited<ReturnType<typeof openProject>>["project"];

export async function readFolders(client: HostServiceClient, project: Project) {
	const others = await client.projectFolders.list.query({
		projectId: project.id,
	});
	return {
		project: {
			id: project.id,
			name: project.name,
			mainFolder: project.repoPath,
		},
		folders: others.map((folder) => ({
			id: folder.id,
			name: folder.name,
			path: folder.path,
			isRepository: folder.isGitRepo,
			/** False: every workspace works in the same files of this folder. */
			hasOwnWorktrees: folder.isGitRepo && folder.isolateInWorktrees,
			exists: folder.exists,
		})),
	};
}
export type ProjectFolders = Awaited<ReturnType<typeof readFolders>>;

export const foldersText = ({ project, folders }: ProjectFolders) =>
	[
		`${project.name}  ${project.mainFolder}`,
		...folders.map(
			(folder) =>
				`  ${folder.name}  ${folder.path}  ${folder.hasOwnWorktrees ? "own worktrees" : "shared"}`,
		),
	].join("\n");

export async function openFolder(
	ctx: CliContext,
	options: { project?: string | null },
	wanted: string,
) {
	const { client, project } = await openProject(ctx, options);
	const { folders } = await readFolders(client, project);
	const path = readPath(wanted);
	return {
		client,
		project,
		folder:
			folders.find((folder) => folder.path === path) ??
			pick(folders, wanted, "folder", (folder) => [folder.name]),
	};
}
