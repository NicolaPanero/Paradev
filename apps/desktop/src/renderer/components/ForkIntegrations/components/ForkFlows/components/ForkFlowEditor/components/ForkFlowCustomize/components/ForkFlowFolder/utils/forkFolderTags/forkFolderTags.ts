import { normalizeWorkspaceTags } from "@superset/shared/workspace-tags";

/** A sidebar folder is a tag. `names` has the folders that the user renamed. */
export function forkFolderText(
	tags: string[],
	names: ReadonlyMap<string, string>,
): string {
	return tags.map((tag) => names.get(tag) ?? tag).join(", ");
}

export function forkFolderTags(
	text: string,
	names: ReadonlyMap<string, string>,
): string[] {
	const renamed = new Map(
		[...names].map(([tag, name]) => [name.trim().toLowerCase(), tag]),
	);
	return normalizeWorkspaceTags(
		text.split(",").map((part) => {
			const name = part.trim().toLowerCase();
			return renamed.get(name) ?? name;
		}),
	);
}
