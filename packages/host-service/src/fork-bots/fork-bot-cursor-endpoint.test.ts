import { afterEach, expect, test } from "bun:test";
import {
	type ForkAnswer,
	forkProvider,
} from "../../test/helpers/fork-provider";
import { forkCursorEndpoint } from "./fork-bot-cursor-endpoint";
import type { ForkCount } from "./fork-bot-server";
import { forkProtoField as field } from "./fork-protobuf";

const APPEND = "/aiserver.v1.BidiService/BidiAppend";
const RUN = field(1, field(1, "").toString("hex"));

const open: { close(): unknown }[] = [];
afterEach(() => {
	for (const item of open.splice(0)) item.close();
});

async function relay(
	count: ForkCount = () => true,
	answers: ForkAnswer[] = [],
) {
	const provider = await forkProvider(answers);
	const endpoint = forkCursorEndpoint(
		{
			host: "provider.invalid",
			root: "",
			setUp: () => ({}),
			sign: async () => ({ authorization: "Bearer fixture-secret" }),
		},
		count,
		provider.send,
	);
	const { url, token } = await endpoint.listen();
	open.push(provider, endpoint);
	const call = (path: string, headers: Record<string, string> = {}) =>
		fetch(`${url}${path}`, {
			method: "POST",
			headers: {
				authorization: `Bearer ${token}`,
				"content-type": "application/proto",
				...headers,
			},
			body: RUN,
		});
	return { ...provider, endpoint, call };
}

test("a run of Cursor goes on with the account of the user", async () => {
	const { call, received, bodies } = await relay();
	const headers = { cookie: "a=b", "x-cursor-client-version": "cli" };
	expect((await call(APPEND, headers)).status).toBe(200);
	expect(received[0]).toMatchObject({
		to: `provider.invalid${APPEND}`,
		headers: {
			authorization: "Bearer fixture-secret",
			"x-cursor-client-version": "cli",
		},
	});
	expect(received[0]?.headers.cookie).toBeUndefined();
	expect(bodies).toEqual([RUN]);
});

test("the relay of Cursor passes nothing but model requests of its own client", async () => {
	const { call, received } = await relay();
	const stranger = { authorization: "Bearer other" };
	expect((await call(APPEND, stranger)).status).toBe(403);
	expect((await call("/aiserver.v1.AiService/Other")).status).toBe(404);
	const server = await call("/aiserver.v1.ServerConfigService/GetServerConfig");
	expect([server.status, await server.text()]).toEqual([200, ""]);
	expect(received).toEqual([]);
});

test("Cursor reads the daily limit of the bot as a usage limit", async () => {
	const { call, received, endpoint } = await relay(() => false);
	const refused = await call(APPEND);
	expect(refused.status).toBe(429);
	expect(await refused.json()).toEqual({
		code: "resource_exhausted",
		message: expect.stringContaining("Daily limit reached"),
	});
	expect(received).toEqual([]);
	expect(endpoint.resetsAtMs()).toBeGreaterThan(Date.now());
});

test("a message that Cursor cannot take does not count", async () => {
	let counted = 0;
	const { call } = await relay(
		(change) => {
			counted += change;
			return true;
		},
		[{ status: 500 }, { status: 0 }],
	);
	expect((await call(APPEND)).status).toBe(500);
	expect((await call(APPEND)).status).toBe(502);
	expect(counted).toBe(0);
	expect((await call(APPEND)).status).toBe(200);
	expect(counted).toBe(1);
});
