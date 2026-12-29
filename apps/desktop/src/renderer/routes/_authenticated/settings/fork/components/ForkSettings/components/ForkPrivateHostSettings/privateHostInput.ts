export function privateHostInput(
	url: string,
	code: string,
): { url: string; code: string } | { error: "url" | "code" } {
	let origin: URL;
	try {
		origin = new URL(url.trim());
	} catch {
		return { error: "url" };
	}
	if (
		origin.protocol !== "https:" ||
		!origin.hostname.endsWith(".ts.net") ||
		origin.pathname !== "/" ||
		origin.search ||
		origin.hash ||
		origin.username
	)
		return { error: "url" };
	const pairing = code.trim();
	if (!/^[\w-]{43}$/.test(pairing)) return { error: "code" };
	return { url: origin.origin, code: pairing };
}
