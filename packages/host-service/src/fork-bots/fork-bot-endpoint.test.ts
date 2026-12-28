import { afterEach, expect, test } from "bun:test";
import {
	type ForkAnswer,
	forkProvider,
} from "../../test/helpers/fork-provider";
import { forkModelEndpoint } from "./fork-bot-endpoint";
import type { ForkBotLogin } from "./fork-bot-login";
import type { ForkCount } from "./fork-bot-server";

const open: { close(): unknown }[] = [];
afterEach(() => {
	for (const item of open.splice(0)) item.close();
});

async function relay(
	agent: "claude" | "codex" | "grok",
	login: Partial<ForkBotLogin>,
	answers: ForkAnswer[] = [],
	count: ForkCount = () => true,
) {
	const provider = await forkProvider(answers);
	const endpoint = forkModelEndpoint(
		agent,
		{
			host: "provider.invalid",
			root: "/v1",
			setUp: () => ({}),
			sign: async () => ({ "x-api-key": "fixture-secret" }),
			...login,
		},
		count,
		provider.send,
	);
	const listening = await endpoint.listen();
	open.push(provider, endpoint);
	const call = (
		path: string,
		headers: Record<string, string | undefined> = {},
		body: object = {},
	) =>
		fetch(`${listening.url}${path}`, {
			method: "POST",
			headers: headers as Record<string, string>,
			body: JSON.stringify(body),
		});
	return { ...listening, endpoint, received: provider.received, call };
}

test("the relay withholds the key, serves only model requests and counts them", async () => {
	let left = 1;
	const { token, received, call } = await relay(
		"claude",
		{},
		[],
		() => left-- > 0,
	);
	const own = { "x-api-key": token };
	expect((await call("/v1/messages")).status).toBe(403);
	expect((await call("/v1/files", own)).status).toBe(404);
	expect((await call("/v1/messages/count_tokens", own)).status).toBe(404);
	const hosted = { tools: [{ type: "web_search_20260209" }] };
	expect((await call("/v1/messages", own, hosted)).status).toBe(400);
	expect(received).toHaveLength(0);
	expect((await call("/v1/messages", own)).status).toBe(200);
	expect(received[0]?.headers["x-api-key"]).toBe("fixture-secret");
	expect((await call("/v1/messages", own)).status).toBe(429);
	expect(received).toHaveLength(1);
});

test("the official Claude client signs in itself, and only its own headers pass", async () => {
	let token = "first";
	const { received, call, endpoint } = await relay(
		"claude",
		{
			tokenFile: "/token",
			sign: async () => ({ authorization: `Bearer ${token}` }),
		},
		[
			{
				status: 200,
				headers: {
					"anthropic-ratelimit-unified-status": "allowed",
					"set-cookie": "a=b",
				},
			},
		],
	);
	const signed = {
		authorization: "Bearer first",
		"anthropic-beta": "oauth-2025-04-20",
		"x-claude-code-session-id": "session",
		cookie: "a=b",
	};
	const answer = await call("/v1/messages?beta=true", signed);
	expect(answer.headers.get("anthropic-ratelimit-unified-status")).toBe(
		"allowed",
	);
	expect(answer.headers.get("set-cookie")).toBeNull();
	expect(received[0]?.to).toBe("provider.invalid/v1/messages?beta=true");
	expect(received[0]?.headers).toMatchObject({
		authorization: "Bearer first",
		"anthropic-beta": "oauth-2025-04-20",
		"x-claude-code-session-id": "session",
	});
	expect(received[0]?.headers.cookie).toBeUndefined();
	const stranger = { authorization: "Bearer other" };
	expect(await (await call("/v1/messages", stranger)).text()).toContain(
		"Unknown caller",
	);
	expect(endpoint.tokenEnded?.()).toBeUndefined();
	token = "second";
	expect((await call("/v1/messages", signed)).status).toBe(403);
	expect(endpoint.tokenEnded?.()).toContain("has a new token");
	expect(received).toHaveLength(1);
});

test("a token that Claude refuses or that is of another account says what to do", async () => {
	const own = { authorization: "Bearer token" };
	const answers = [
		{ status: 401 },
		{ status: 200, headers: { "anthropic-organization-id": "other" } },
		{ status: 200, headers: { "anthropic-organization-id": "acme" } },
	];
	const { call, endpoint } = await relay(
		"claude",
		{ tokenFile: "/token", organization: "acme", sign: async () => own },
		answers,
	);
	const refused = async (words: string) => {
		expect((await call("/v1/messages", own)).status).toBe(403);
		expect(endpoint.tokenEnded?.()).toContain(words);
	};
	await refused("no longer accepts");
	await refused("another Claude account");
	expect((await call("/v1/messages", own)).status).toBe(200);
	expect(endpoint.tokenEnded?.()).toBeUndefined();
});

test("a refused ChatGPT login is renewed once, and the request counts once", async () => {
	let counted = 0;
	const { token, received, call } = await relay(
		"codex",
		{
			sign: async (rejected) => ({
				authorization: rejected ? "Bearer new" : "Bearer old",
				"chatgpt-account-id": "account",
			}),
		},
		[{ status: 401 }, { status: 200 }],
		() => ++counted > 0,
	);
	const answer = await call("/v1/responses", {
		authorization: `Bearer ${token}`,
	});
	expect(answer.status).toBe(200);
	expect(received.map(({ headers }) => headers.authorization)).toEqual([
		"Bearer old",
		"Bearer new",
	]);
	expect(received[1]?.headers["chatgpt-account-id"]).toBe("account");
	expect(counted).toBe(1);
});

test("a request that the provider cannot answer does not count", async () => {
	let counted = 0;
	const { token, call } = await relay(
		"codex",
		{},
		[{ status: 500 }, { status: 0 }, { status: 400 }],
		(change) => {
			counted += change;
			return true;
		},
	);
	const own = { authorization: `Bearer ${token}` };
	expect((await call("/v1/responses", own)).status).toBe(500);
	expect((await call("/v1/responses", own)).status).toBe(502);
	expect(counted).toBe(0);
	expect((await call("/v1/responses", own)).status).toBe(400);
	expect(counted).toBe(1);
});

test("a chat knows when its usage limit ends", async () => {
	const claude = await relay("claude", {}, [
		{
			status: 429,
			headers: {
				"anthropic-ratelimit-unified-status": "rejected",
				"anthropic-ratelimit-unified-reset": "1800000000",
			},
		},
	]);
	await claude.call("/v1/messages", { "x-api-key": claude.token });
	expect(claude.endpoint.resetsAtMs()).toBe(1_800_000_000_000);

	const codex = await relay("codex", {}, [
		{ status: 429, body: '{"error":{"resets_at":1800000001}}' },
	]);
	const own = { authorization: `Bearer ${codex.token}` };
	const refused = await codex.call("/v1/responses", own);
	expect(await refused.text()).toContain("1800000001");
	expect(codex.endpoint.resetsAtMs()).toBe(1_800_000_001_000);

	const spent = await relay("codex", {}, [], () => false);
	const today = await spent.call("/v1/responses", {
		authorization: `Bearer ${spent.token}`,
	});
	expect(await today.json()).toMatchObject({
		error: { type: "usage_limit_reached" },
	});
	const midnight = new Date(spent.endpoint.resetsAtMs() ?? 0);
	expect(midnight.getHours()).toBe(0);
	expect(midnight.getTime()).toBeGreaterThan(Date.now());
});

test("a model of Grok with a key of its own signs with that key", async () => {
	const key = (name: string) => ({
		host: `${name}.invalid`,
		root: "/api/v1",
		sign: async () => ({ authorization: `Bearer ${name}` }),
	});
	let left = 2;
	const { token, received, call } = await relay(
		"grok",
		{ ...key("shared"), others: [key("own")] },
		[],
		() => left-- > 0,
	);
	const own = { authorization: `Bearer ${token}`, "x-email": "bot@localhost" };
	await call("/v1/responses", own);
	await call("/1/v1/chat/completions", own);
	expect(
		received.map(({ to, headers }) => [to, headers.authorization]),
	).toEqual([
		["shared.invalid/api/v1/responses", "Bearer shared"],
		["own.invalid/api/v1/chat/completions", "Bearer own"],
	]);
	expect(received[0]?.headers["x-email"]).toBeUndefined();
	expect((await call("/2/v1/responses", own)).status).toBe(404);
	expect((await call("/v1/files", own)).status).toBe(404);
	const spent = await call("/v1/responses", own);
	expect(spent.status).toBe(429);
	expect(await spent.json()).toMatchObject({
		error: expect.stringContaining("Daily limit reached"),
	});
});
