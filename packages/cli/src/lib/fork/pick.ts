import { CLIError } from "@superset/cli-framework";

export const sameText = (a: string | null | undefined, b: string) =>
	a?.trim().toLowerCase() === b.trim().toLowerCase();

/** The one item with this ID, or with this name when only one has it. */
export function pick<T extends { id: string }>(
	items: T[],
	wanted: string,
	kind: string,
	namesOf: (item: T) => (string | null | undefined)[],
): T {
	const found = items.filter((item) => item.id === wanted.trim());
	if (!found.length)
		found.push(
			...items.filter((item) =>
				namesOf(item).some((name) => sameText(name, wanted)),
			),
		);
	const [only, second] = found;
	if (only && !second) return only;
	if (second)
		throw new CLIError(
			`More than one ${kind} is called "${wanted}"`,
			`Pass the ID: ${found.map((item) => item.id).join(", ")}`,
		);
	throw new CLIError(
		`There is no ${kind} "${wanted}"`,
		items.length
			? `Choose one of: ${items.map((item) => namesOf(item).find(Boolean) ?? item.id).join(", ")}`
			: `There is no ${kind} on this computer yet`,
	);
}
