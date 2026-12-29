import { afterEach, expect, setSystemTime, test } from "bun:test";
import { TRPCError } from "@trpc/server";
import { forkAutomationFixture } from "../../test/helpers/fork-automation-fixture";
import { ForkCooldown, forkRetryAfterMs } from "./fork-cooldown";
import { forkFetch } from "./fork-http";
import { forkServices } from "./fork-services";
import { forkRefreshSidebarPullRequest } from "./fork-sidebar-pull-requests";
import { ForkConnectionStore } from "./fork-store";

afterEach(() => {
	setSystemTime();
});

const repository = {
	provider: "bitbucket" as const,
	host: "bitbucket.org",
	owner: "team",
	name: "cooldown",
};

function bitbucket(respond: (path: string) => unknown) {
	const calls: string[] = [];
	const fixture = forkAutomationFixture({
		forkTransport: async (raw: string) => {
			const path = new URL(raw).pathname;
			calls.push(path);
			return respond(path);
		},
	});
	const store = new ForkConnectionStore(fixture.db, "org");
	const account = store.create("bitbucket", "token", null);
	store.save(account, { token: "t", email: "qa@example.test" });
	return { ...fixture, calls, account, scm: forkServices(fixture.ctx).scm };
}

test("a rate limit holds back reads for the time the service asks, not writes", async () => {
	let now = 1_000;
	const cooldown = new ForkCooldown(() => now);
	let calls = 0;
	const limited = () =>
		forkFetch("https://api.bitbucket.org/2.0/user", {}, (async () => {
			calls++;
			return new Response("", {
				status: 429,
				headers: { "retry-after": "120" },
			});
		}) as unknown as typeof fetch);
	const read = () => cooldown.run("bb", "GET", limited);
	await expect(read()).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
	now += 119_000;
	await expect(read()).rejects.toThrow("Next try in 1 s.");
	expect(calls).toBe(1);
	expect(await cooldown.run("bb", "POST", async () => "sent")).toBe("sent");
	expect(await cooldown.run("other", "GET", async () => "read")).toBe("read");
	now += 1_000;
	expect(await cooldown.run("bb", "GET", async () => "read")).toBe("read");
});

test("a pull request that cannot be read is tried again after a minute", async () => {
	const { ctx, calls, account, sqlite } = bitbucket(() => {
		throw new TRPCError({ code: "BAD_GATEWAY" });
	});
	const stored = {
		repository,
		connectionId: account.id,
		number: 7,
		state: "open",
	} as Parameters<typeof forkRefreshSidebarPullRequest>[2];
	try {
		const refresh = (now: number) =>
			forkRefreshSidebarPullRequest(ctx, "w", stored, now);
		expect(await refresh(100_000)).toBeNull();
		await refresh(110_000);
		expect(calls).toHaveLength(1);
		await refresh(160_000);
		expect(calls).toHaveLength(2);
	} finally {
		sqlite.close();
	}
});

test("diff counts are read again only when a compared commit changes", async () => {
	const { calls, account, scm, sqlite } = bitbucket(() => ({
		values: [{ lines_added: 2, lines_removed: 1 }],
	}));
	try {
		const read = (commits: string) =>
			scm.diffstat(account.id, repository, 7, commits);
		setSystemTime(new Date("2026-01-01T10:00:00Z"));
		await read("head..base");
		setSystemTime(new Date("2026-01-01T10:30:00Z"));
		expect(await read("head..base")).toEqual({ additions: 2, deletions: 1 });
		expect(calls).toHaveLength(1);
		await read("head..base-2");
		expect(calls).toHaveLength(2);
	} finally {
		sqlite.close();
	}
});

test("a used-up Sentry rate limit waits until it resets", () => {
	expect(
		forkRetryAfterMs(
			new Headers({
				"x-sentry-rate-limit-remaining": "0",
				"x-sentry-rate-limit-reset": "130",
			}),
			100_000,
		),
	).toBe(30_000);
});
