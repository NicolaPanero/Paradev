/** Where the page of the bots is. */
export interface ForkBotsSearch {
	/** The bot to show. */
	bot?: string;
	/** The bot in the form: an ID, or "new". */
	edit?: string;
}

const text = (value: unknown) =>
	typeof value === "string" && value ? value.slice(0, 200) : undefined;

export function forkBotsSearch(
	search: Record<string, unknown>,
): ForkBotsSearch {
	return { bot: text(search.bot), edit: text(search.edit) };
}
