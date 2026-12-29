import { createHash } from "node:crypto";
import { ACCOUNT_QUOTA_PROVIDER_MS } from "@superset/shared/fork-account-usage";

interface FetchResponse {
	headers: { get(name: string): string | null; has(name: string): boolean };
	status: number;
	statusText: string;
	ok: boolean;
	json(): Promise<unknown>;
	arrayBuffer(): Promise<ArrayBuffer>;
	clone(): FetchResponse;
}
const TTL = ACCOUNT_QUOTA_PROVIDER_MS;
const FAILURE_MS = 30_000;
/** Repeated clicks on Refresh inside this gap reuse the last read. */
export const QUOTA_REFRESH_GAP_MS = 15_000;
interface QuotaEntry {
	at: number;
	until: number;
	credentialKey: string;
	promise: Promise<FetchResponse>;
	limited?: boolean;
}
const entries = new Map<string, QuotaEntry>();

export function retryAfterMs(value: string | null, now = Date.now()) {
	if (!value) return TTL;
	const seconds = Number(value);
	return Number.isFinite(seconds)
		? Math.max(0, seconds * 1000)
		: Math.max(TTL, Date.parse(value) - now || TTL);
}

export async function quotaFetch(
	url: string,
	init: RequestInit,
	identity?: string,
): Promise<FetchResponse> {
	const credentialKey = createHash("sha256")
		.update(JSON.stringify(init.headers ?? {}))
		.digest("hex");
	const key = createHash("sha256")
		.update(url + (identity ?? credentialKey))
		.digest("hex");
	const now = Date.now();
	const existing = entries.get(key);
	if (existing && now < existing.until) {
		const response = await existing.promise;
		if (existing.credentialKey === credentialKey || response.status === 429)
			return response.clone();
	}
	for (const [id, entry] of entries) if (now >= entry.until) entries.delete(id);
	if (entries.size >= 384) throw new Error("quota_request_capacity");
	const entry: QuotaEntry = {
		at: now,
		until: now + TTL,
		credentialKey,
		promise: Promise.resolve(new Response()),
	};
	const retrySoon = () => {
		entry.until = Math.min(entry.until, now + FAILURE_MS);
	};
	entry.promise = fetch(url, init).then(async (response) => {
		if (response.status >= 500) retrySoon();
		if (response.status === 429) entry.limited = true;
		if (response.status === 429)
			entry.until =
				now +
				Math.max(TTL, retryAfterMs(response.headers.get("retry-after"), now));
		const headers = new Headers(response.headers);
		headers.set("x-superset-quota-sampled-at", String(now));
		headers.set("x-superset-quota-key", key);
		if (response.status === 429)
			headers.set("x-superset-quota-retry-at", String(entry.until));
		return new Response(await response.arrayBuffer(), {
			status: response.status,
			statusText: response.statusText,
			headers,
		});
	});
	entries.set(key, entry);
	entry.promise.catch(retrySoon);
	return (await entry.promise).clone();
}

/** After a read, lets the next one reach the provider sooner than the default wait, unless the provider asked to wait. */
export function tightenQuotaFetch(response: FetchResponse, ms: number) {
	const key = response.headers.get("x-superset-quota-key");
	const entry = key ? entries.get(key) : undefined;
	if (!entry || entry.limited) return;
	const sampledAt = Number(response.headers.get("x-superset-quota-sampled-at"));
	if (Number.isFinite(sampledAt))
		entry.until = Math.min(entry.until, sampledAt + ms);
}

export function quotaResponseTiming(response: FetchResponse) {
	return {
		fetchedAt: new Date(
			Number(response.headers.get("x-superset-quota-sampled-at")) || Date.now(),
		),
		...(response.headers.has("x-superset-quota-retry-at")
			? {
					retryAt: new Date(
						Number(response.headers.get("x-superset-quota-retry-at")),
					),
				}
			: {}),
	};
}

export async function invalidateQuotaFetch(url: string, identity: string) {
	const key = createHash("sha256")
		.update(url + identity)
		.digest("hex");
	const entry = entries.get(key);
	if (!entry) return;
	try {
		if ((await entry.promise).status === 429) return;
	} catch {}
	if (entries.get(key) === entry) entries.delete(key);
}

/** Lets the next read reach the provider again, except where it asked to wait. */
export function expireQuotaFetches(minAgeMs = 0, now = Date.now()) {
	for (const [id, entry] of entries)
		if (!entry.limited && now - entry.at >= minAgeMs) entries.delete(id);
}
