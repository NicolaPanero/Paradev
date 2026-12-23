import type { ForkFetchInit } from "../../src/fork-integrations/fork-http";
import { forkServices } from "../../src/fork-integrations/fork-services";
import { ForkConnectionStore } from "../../src/fork-integrations/fork-store";
import { forkAutomationFixture } from "./fork-automation-fixture";

/** An in-memory host with one Sentry account. `respond` answers its requests. */
export function forkSentryFixture(respond: (url: URL) => unknown) {
	const calls: { url: URL; authorization: string | null }[] = [];
	const { ctx, db } = forkAutomationFixture({
		forkTransport: async (raw: string, init: ForkFetchInit = {}) => {
			const url = new URL(raw);
			calls.push({
				url,
				authorization: new Headers(init.headers).get("authorization"),
			});
			return respond(url);
		},
	});
	const store = new ForkConnectionStore(db, "org");
	const account = store.save(
		{
			...store.create("sentry", "token", "https://us.sentry.io"),
			identity: { id: "1", login: "acme", name: "Acme", avatarUrl: null },
		},
		{ token: "fixture" },
	);
	return { ctx, calls, store, account, api: forkServices(ctx).api };
}

export function sentryIssueFixture(values: Record<string, unknown> = {}) {
	return {
		id: "42",
		shortId: "APP-1A",
		title: "TypeError: total is undefined",
		culprit: "cart.total",
		permalink: "https://acme.sentry.io/issues/42/",
		level: "error",
		status: "unresolved",
		substatus: "new",
		count: "3",
		userCount: 2,
		firstSeen: "2026-12-20T08:00:00Z",
		lastSeen: "2026-12-21T08:00:00Z",
		project: { id: "7", slug: "app", name: "App" },
		...values,
	};
}
