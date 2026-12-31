import { decrypt } from "@superset/shared/auth-token-crypto";

const MAX_OPEN = 64;
const opened = new Map<string, string>();

/**
 * Opens a stored secret once. Each opening derives a key, which stops the
 * whole service for about 30 ms, and one request reads its account 4 times.
 */
export function openForkSecret(
	sealed: string,
	open: (data: Buffer) => string = decrypt,
): string {
	const known = opened.get(sealed);
	if (known !== undefined) return known;
	const text = open(Buffer.from(sealed, "base64"));
	if (opened.size >= MAX_OPEN) {
		const oldest = opened.keys().next().value;
		if (oldest !== undefined) opened.delete(oldest);
	}
	opened.set(sealed, text);
	return text;
}

export function forgetForkSecret(sealed: string | null): void {
	if (sealed) opened.delete(sealed);
}
