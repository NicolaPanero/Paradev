export function repositoryName(url: string): string {
	return (
		url
			.trim()
			.replace(/\/+$/, "")
			.replace(/\.git$/, "")
			.split(/[/:]/)
			.filter(Boolean)
			.at(-1) ?? ""
	);
}
