import { expect, test } from "bun:test";
import { TRPCError } from "@trpc/server";
import { forkSentryFixture } from "../../test/helpers/fork-sentry-fixture";
import type { forkFetch } from "./fork-http";
import { forkSentryAccount } from "./fork-sentry-account";

const organization = (slug: string, regionUrl: string) => ({
	id: `id-${slug}`,
	slug,
	name: slug.toUpperCase(),
	links: { regionUrl },
});

function transport(answer: unknown) {
	const calls: string[] = [];
	return {
		calls,
		send: (async (url: string) => {
			calls.push(url);
			if (answer instanceof Error) throw answer;
			return answer;
		}) as unknown as typeof forkFetch,
	};
}

test("a token of one organization needs no name and uses the address of its region", async () => {
	const { send, calls } = transport([
		organization("acme", "https://de.sentry.io"),
	]);
	expect(await forkSentryAccount(send, { token: "t" })).toEqual({
		site: "https://de.sentry.io",
		identity: { id: "id-acme", login: "acme", name: "ACME", avatarUrl: null },
	});
	expect(calls).toEqual(["https://sentry.io/api/0/organizations/"]);
});

test("a token of several organizations asks for one of them", async () => {
	const { send } = transport([
		organization("acme", "https://us.sentry.io"),
		organization("beta", "https://us.sentry.io"),
	]);
	await expect(forkSentryAccount(send, { token: "t" })).rejects.toMatchObject({
		code: "BAD_REQUEST",
		message:
			"This token sees more than one Sentry organization. Choose one: acme, beta",
	});
});

test("a self-hosted Sentry keeps the address the user typed", async () => {
	const { send, calls } = transport(
		organization("acme", "http://sentry-internal:9000"),
	);
	const account = await forkSentryAccount(send, {
		token: "t",
		site: "https://sentry.example.com/organizations/acme/issues/",
		organization: "acme",
	});
	expect(account.site).toBe("https://sentry.example.com");
	expect(calls).toEqual([
		"https://sentry.example.com/api/0/organizations/acme/?detailed=0",
	]);
});

test("a token is never sent over plain HTTP", async () => {
	const { send, calls } = transport([]);
	await expect(
		forkSentryAccount(send, { token: "t", site: "http://sentry.example.com" }),
	).rejects.toMatchObject({ code: "BAD_REQUEST" });
	expect(calls).toEqual([]);
});

test.each([
	["UNAUTHORIZED", "Sentry does not accept this token"],
	["NOT_FOUND", "This token sees no Sentry organization with that name"],
] as const)("an account refused with %s says why", async (code, message) => {
	const { send } = transport(new TRPCError({ code }));
	await expect(
		forkSentryAccount(send, { token: "t", organization: "acme" }),
	).rejects.toThrow(message);
});

test("an account is connected only when its token can read errors", async () => {
	const { api, account } = forkSentryFixture((url) => {
		if (url.pathname.endsWith("/issues/"))
			throw new TRPCError({ code: "FORBIDDEN" });
		return organization("acme", "https://us.sentry.io");
	});
	expect(await api.verify(account.id)).toMatchObject({
		state: "error",
		error:
			"This token cannot read Sentry errors. Create one with read access to Organization and to Issue & Event.",
		identity: { login: "acme" },
	});
});
