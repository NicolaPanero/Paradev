import { CLIError, string } from "@superset/cli-framework";
import { readPublicEnv } from "@superset/shared/public-env";
import { command } from "../../../lib/command";
import { folderArg, openFolder, projectOptions } from "../shared";

export default command({
	description:
		"Give a workspace that exists already its own worktree of a repository of the project",
	args: [folderArg],
	options: {
		workspace: string().desc("Workspace ID (default: this one)"),
		...projectOptions,
	},
	run: async ({ ctx, args, options }) => {
		const workspaceId = options.workspace ?? readPublicEnv("WORKSPACE_ID");
		if (!workspaceId)
			throw new CLIError(
				"No workspace",
				"Run it in a workspace, or pass --workspace",
			);
		const { client, folder } = await openFolder(
			ctx,
			options,
			args.folder as string,
		);
		const result = await client.projectFolders.isolate.mutate({
			workspaceId,
			folderId: folder.id,
		});
		return {
			data: { workspaceId, folder: folder.name, ...result },
			message: result.isolated
				? `The workspace has its own worktree of ${folder.name}.`
				: `The workspace still shares ${folder.name}.`,
		};
	},
});
