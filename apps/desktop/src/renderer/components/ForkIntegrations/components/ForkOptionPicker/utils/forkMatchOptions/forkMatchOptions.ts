export interface ForkOption {
	value: string;
	label: string;
	detail?: string;
}

/** The options with every word of the search, with the values of `first` on top. */
export function forkMatchOptions(
	options: ForkOption[],
	search: string,
	first: ReadonlySet<string>,
): ForkOption[] {
	const words = search.toLowerCase().split(/\s+/).filter(Boolean);
	const matches = options.filter((option) => {
		const text =
			`${option.label} ${option.detail ?? ""} ${option.value}`.toLowerCase();
		return words.every((word) => text.includes(word));
	});
	return [
		...matches.filter((option) => first.has(option.value)),
		...matches.filter((option) => !first.has(option.value)),
	];
}
