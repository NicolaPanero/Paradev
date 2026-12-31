import { command } from "../../../lib/command";
import {
	folderArg,
	foldersText,
	openFolder,
	projectOptions,
	readFolders,
} from "../shared";

export default command({
	description: "Take a folder out of a project. Its files stay on the disk",
	args: [folderArg],
	options: projectOptions,
	run: async ({ ctx, args, options }) => {
		const { client, project, folder } = await openFolder(
			ctx,
			options,
			args.folder as string,
		);
		await client.projectFolders.remove.mutate({ id: folder.id });
		const data = await readFolders(client, project);
		return { data, message: foldersText(data) };
	},
});
