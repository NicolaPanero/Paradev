export function forkQueryProject(jql: string): string {
	if (/\bOR\b/i.test(jql)) return "";
	return (
		jql
			.trim()
			.replace(/^filter\s*=\s*"?\d+"?\s+AND\s+/i, "")
			.replace(/^assignee\s*=\s*currentUser\(\)\s+AND\s+/i, "")
			.match(
				/^\s*project\s*=\s*["']?([a-z][a-z0-9_]*)["']?(?:\s+(?:AND|ORDER)\s|\s*$)/i,
			)?.[1]
			?.toUpperCase() ?? ""
	);
}
