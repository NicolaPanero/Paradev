import { z } from "zod";

const SECONDS_LIMIT = 1e11;

const timestamp = z
	.union([z.number(), z.string()])
	.transform((value) => {
		const parsed = typeof value === "number" ? value : Date.parse(value);
		return parsed < SECONDS_LIMIT ? parsed * 1000 : parsed;
	})
	.refine(Number.isFinite);

export const pendingBrowserId = z.string().uuid();
export const authorizedBrowserId = z.string().regex(/^[0-9a-f]{64}\.browser$/);

const browserAccess = z.object({
	pending: z.array(
		z.object({
			id: pendingBrowserId,
			code: z.string().regex(/^\d{4}$/),
			label: z.string().max(200),
			expiresAt: timestamp,
		}),
	),
	browsers: z.array(
		z.object({
			id: authorizedBrowserId,
			label: z.string().max(200),
			lastActive: timestamp,
		}),
	),
});

export type BrowserAccess = z.infer<typeof browserAccess>;
export type BrowserAccessResult =
	| ({ supported: true } & BrowserAccess)
	| { supported: false };

export const browserAccessDecision = z.discriminatedUnion("action", [
	z.object({
		action: z.enum(["approve", "deny"]),
		id: pendingBrowserId,
	}),
	z.object({ action: z.literal("revoke"), id: authorizedBrowserId }),
]);

export type BrowserAccessDecision = z.infer<typeof browserAccessDecision>;

interface PrivateHostCredentials {
	url: string;
	token: string;
}

function send(
	host: PrivateHostCredentials,
	path: string,
	init: RequestInit,
	fetchImpl: typeof fetch,
	timeoutMs: number,
) {
	return fetchImpl(`${host.url}${path}`, {
		...init,
		redirect: "error",
		signal: AbortSignal.timeout(timeoutMs),
		headers: {
			...init.headers,
			Authorization: `Bearer ${host.token}`,
		},
	});
}

export async function listBrowserAccess(
	host: PrivateHostCredentials,
	fetchImpl: typeof fetch = fetch,
	timeoutMs = 5000,
): Promise<BrowserAccessResult> {
	const response = await send(
		host,
		"/browser-access",
		{ method: "GET" },
		fetchImpl,
		timeoutMs,
	);
	if (response.status === 404) return { supported: false };
	if (!response.ok)
		throw Error(`Browser access request failed (${response.status})`);
	return { supported: true, ...browserAccess.parse(await response.json()) };
}

export async function decideBrowserAccess(
	host: PrivateHostCredentials,
	decision: BrowserAccessDecision,
	fetchImpl: typeof fetch = fetch,
	timeoutMs = 10000,
): Promise<void> {
	const response = await send(
		host,
		`/browser-access/${decision.action}/${decision.id}`,
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: "{}",
		},
		fetchImpl,
		timeoutMs,
	);
	if (!response.ok)
		throw Error(`Browser access request failed (${response.status})`);
}
