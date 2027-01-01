import { command } from "../../../lib/command";
import {
	foldersText,
	openProject,
	projectOptions,
	readFolders,
} from "../shared";

export default command({
	description: "List the folders and repositories of a project",
	options: projectOptions,
	run: async ({ ctx, options }) => {
		const { client, project } = await openProject(ctx, options);
		const data = await readFolders(client, project);
		return { data, message: foldersText(data) };
	},
});
