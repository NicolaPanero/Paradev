import { boolean, CLIError } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import {
	folderArg,
	foldersText,
	openFolder,
	projectOptions,
	readFolders,
} from "../shared";

export default command({
	description:
		"Choose if new workspaces get their own worktree of a repository, or share its files",
	args: [folderArg],
	options: {
		ownWorktrees: boolean().desc(
			"A worktree for each workspace. --no-own-worktrees shares the files",
		),
		...projectOptions,
	},
	run: async ({ ctx, args, options }) => {
		if (options.ownWorktrees == null)
			throw new CLIError(
				"Nothing to change",
				"Pass --own-worktrees or --no-own-worktrees",
			);
		const { client, project, folder } = await openFolder(
			ctx,
			options,
			args.folder as string,
		);
		if (!folder.isRepository && options.ownWorktrees)
			throw new CLIError(`${folder.name} is not a Git repository`);
		await client.projectFolders.setIsolate.mutate({
			id: folder.id,
			isolateInWorktrees: options.ownWorktrees,
		});
		const data = await readFolders(client, project);
		return { data, message: foldersText(data) };
	},
});
