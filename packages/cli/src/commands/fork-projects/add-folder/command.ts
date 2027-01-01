import { positional } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import {
	foldersText,
	openProject,
	projectOptions,
	readFolders,
	readPath,
} from "../shared";

export default command({
	description:
		"Add folders to a project. New workspaces get their own worktree of each repository",
	args: [
		positional("path").required().variadic().desc("Folder on this computer"),
	],
	options: projectOptions,
	run: async ({ ctx, args, options }) => {
		const { client, project } = await openProject(ctx, options);
		await client.project.attachFolders.mutate({
			projectId: project.id,
			folders: (args.path as string[]).map(readPath),
		});
		const data = await readFolders(client, project);
		return { data, message: foldersText(data) };
	},
});
