export function sshTargetFromUrl(url: string): string {
	try {
		return new URL(url.trim()).hostname.split(".")[0] ?? "";
	} catch {
		return "";
	}
}
