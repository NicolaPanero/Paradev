import type { ForkSentryProject } from "@superset/shared/fork-integrations";

/** The environments of the chosen projects, those that more projects share first. */
export function forkSentryEnvironments(
	projects: ForkSentryProject[],
	chosen: string[],
): string[] {
	const counts = new Map<string, number>();
	for (const project of projects) {
		if (chosen.length && !chosen.includes(project.slug)) continue;
		for (const name of project.environments)
			counts.set(name, (counts.get(name) ?? 0) + 1);
	}
	return [...counts]
		.sort(([a, uses], [b, others]) => others - uses || a.localeCompare(b))
		.map(([name]) => name);
}
