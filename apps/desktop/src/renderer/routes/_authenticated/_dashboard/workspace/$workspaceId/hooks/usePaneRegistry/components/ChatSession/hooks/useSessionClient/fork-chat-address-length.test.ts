import { afterEach, expect, test } from "bun:test";
import {
	removeHostServiceSecret,
	setHostServiceSecret,
} from "renderer/lib/host-service-auth";
import { chatTransportFor } from "./useSessionClient";

const HOST_URL = "http://127.0.0.1:4879";
const NODE_MAX_HEADER_SIZE = 16_384;
const OTHER_HEADERS = 2_048;
const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
	removeHostServiceSecret(HOST_URL);
});

/** Answers like the host: each request gets the results that it names. */
function recordAddresses(): string[] {
	const addresses: string[] = [];
	globalThis.fetch = (async (input: RequestInfo | URL) => {
		const address = new URL(String(input));
		addresses.push(address.href);
		const inputs: Record<string, { itemIds: string[] }> = JSON.parse(
			address.searchParams.get("input") ?? "{}",
		);
		return Response.json(
			Object.values(inputs).map(({ itemIds }) => ({
				result: {
					data: { ok: true, items: itemIds.map((id) => ({ item: { id } })) },
				},
			})),
		);
	}) as typeof fetch;
	return addresses;
}

const tooLong = (address: string) =>
	address.length > NODE_MAX_HEADER_SIZE - OTHER_HEADERS;

const idsOf = (length: number) =>
	Array.from({ length: 100 }, (_, index) =>
		`toolu_${index}_`.padEnd(length, "0"),
	);

test("a fast scroll never asks for more tool results in one address than the host accepts", async () => {
	setHostServiceSecret(HOST_URL, "secret");
	const addresses = recordAddresses();
	const transport = chatTransportFor(HOST_URL);

	const answers = await Promise.all(
		Array.from({ length: 6 }, () =>
			transport.getItemBodies({ sessionId: "session-1", itemIds: idsOf(30) }),
		),
	);

	expect(answers).toHaveLength(6);
	expect(addresses.filter(tooLong)).toEqual([]);
});

test("tool results with long ids all arrive, in more requests", async () => {
	setHostServiceSecret(HOST_URL, "secret");
	const addresses = recordAddresses();
	const itemIds = idsOf(160);

	const answer = await chatTransportFor(HOST_URL).getItemBodies({
		sessionId: "session-1",
		itemIds,
	});

	expect(answer.ok && answer.items.map(({ item }) => item.id)).toEqual(itemIds);
	expect(addresses.length).toBeGreaterThan(1);
	expect(addresses.filter(tooLong)).toEqual([]);
});
