import { isAbsolute, normalize, relative, sep } from "node:path";

export type FolderRefusal =
	| "not-absolute"
	| "system-folder"
	| "contains-app-data"
	| "shared-with-project";

const within = (child: string, parent: string) => {
	const path = relative(parent, child);
	return path === "" || (!path.startsWith("..") && !isAbsolute(path));
};

export function projectFolderRefusal(input: {
	folder: string;
	home: string;
	appHome: string;
	otherPaths: string[];
}): FolderRefusal | null {
	if (!isAbsolute(input.folder)) return "not-absolute";
	const folder = normalize(input.folder).replace(/[\\/]+$/, "") || sep;
	const home = normalize(input.home);
	if (folder.split(sep).filter(Boolean).length < 2 || within(home, folder))
		return "system-folder";
	if (within(normalize(input.appHome), folder)) return "contains-app-data";
	if (
		input.otherPaths.some(
			(path) =>
				within(normalize(path), folder) || within(folder, normalize(path)),
		)
	)
		return "shared-with-project";
	return null;
}
