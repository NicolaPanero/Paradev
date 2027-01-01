import { boolean, positional, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import {
	foldersText,
	localOption,
	openProject,
	readFolders,
	readPath,
} from "../shared";

export default command({
	description:
		"Create a project from more repositories and folders. Each one can also be in other projects",
	args: [positional("name").required().desc("Name of the project")],
	options: {
		main: string()
			.required()
			.desc("Main repository. The branch of a workspace is its branch"),
		folder: string()
			.variadic()
			.desc("Another repository or folder. Repeatable"),
		init: boolean().desc(
			"Make the main folder a Git repository when it is not",
		),
		...localOption,
	},
	run: async ({ ctx, args, options }) => {
		const client = await resolveHostClient(ctx, {});
		const { projectId } = await client.project.createGroup.mutate({
			name: args.name as string,
			primaryPath: readPath(options.main),
			folders: (options.folder ?? []).map(readPath),
			initIfNeeded: options.init ?? undefined,
		});
		const { project } = await openProject(ctx, { project: projectId });
		const data = await readFolders(client, project);
		return { data, message: foldersText(data) };
	},
});
