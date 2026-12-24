import { expect, test } from "bun:test";
import {
	browserAccessDecision,
	decideBrowserAccess,
	listBrowserAccess,
} from "./fork-private-host-browser-access";

const host = { url: "https://dev.example.ts.net", token: "t".repeat(43) };
const pendingId = "7d5a4b9e-6f0b-4c43-a1c2-4d0f2b8e9a10";
const browserId = `${"ab".repeat(32)}.browser`;

function reply(status: number, body: unknown) {
	const calls: { url: string; init: RequestInit }[] = [];
	const fetchImpl = (async (url: string, init: RequestInit) => {
		calls.push({ url, init });
		return new Response(JSON.stringify(body), { status });
	}) as unknown as typeof fetch;
	return { calls, fetchImpl };
}

test("lists pending and authorized browsers with the device token", async () => {
	const { calls, fetchImpl } = reply(200, {
		pending: [
			{
				id: pendingId,
				code: "0427",
				label: "Safari on iPhone",
				expiresAt: "2026-12-04T10:00:00Z",
			},
		],
		browsers: [{ id: browserId, label: "Chrome", lastActive: 1_780_000_000 }],
	});
	const result = await listBrowserAccess(host, fetchImpl);
	expect(calls[0]?.url).toBe(`${host.url}/browser-access`);
	expect((calls[0]?.init.headers as Record<string, string>).Authorization).toBe(
		`Bearer ${host.token}`,
	);
	expect(result).toMatchObject({
		supported: true,
		pending: [{ code: "0427", expiresAt: Date.parse("2026-12-04T10:00:00Z") }],
		browsers: [{ lastActive: 1_780_000_000_000 }],
	});
});

test("an old host without the route reports no support", async () => {
	const { fetchImpl } = reply(404, {});
	expect(await listBrowserAccess(host, fetchImpl)).toEqual({
		supported: false,
	});
});

test("a malformed pending id is rejected", async () => {
	const { fetchImpl } = reply(200, {
		pending: [{ id: "1", code: "0427", label: "x", expiresAt: 1 }],
		browsers: [],
	});
	await expect(listBrowserAccess(host, fetchImpl)).rejects.toThrow();
});

test("a decision posts JSON to the action route and fails on HTTP errors", async () => {
	const ok = reply(200, {});
	await decideBrowserAccess(
		host,
		{ action: "revoke", id: browserId },
		ok.fetchImpl,
	);
	expect(ok.calls[0]?.url).toBe(
		`${host.url}/browser-access/revoke/${browserId}`,
	);
	expect(ok.calls[0]?.init.method).toBe("POST");
	const headers = ok.calls[0]?.init.headers as Record<string, string>;
	expect(headers.Authorization).toBe(`Bearer ${host.token}`);
	expect(headers["Content-Type"]).toBe("application/json");
	expect(Object.keys(headers).map((name) => name.toLowerCase())).not.toContain(
		"origin",
	);
	const failed = reply(404, {});
	await expect(
		decideBrowserAccess(
			host,
			{ action: "approve", id: pendingId },
			failed.fetchImpl,
		),
	).rejects.toThrow("(404)");
});

test("decision ids must match their action", () => {
	expect(
		browserAccessDecision.safeParse({ action: "approve", id: browserId })
			.success,
	).toBe(false);
	expect(
		browserAccessDecision.safeParse({ action: "revoke", id: pendingId })
			.success,
	).toBe(false);
});
