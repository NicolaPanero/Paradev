import { expect, test } from "bun:test";
import {
	FORK_SENTRY_DEFAULT_SEARCH,
	type ForkSentryIssue,
} from "@superset/shared/fork-integrations";
import type { ForkAutomationRule } from "./fork-automation-sources";
import type { ForkSentryProvider } from "./fork-sentry";
import { forkReadSentryEvents, forkSentryEvents } from "./fork-sentry-source";

const issue = (values: Partial<ForkSentryIssue> = {}): ForkSentryIssue => ({
	id: "42",
	shortId: "APP-1A",
	title: "TypeError: total is undefined",
	culprit: "cart.total",
	url: "https://acme.sentry.io/issues/42/",
	level: "error",
	count: 3,
	userCount: 2,
	firstSeen: "2026-12-20T08:00:00Z",
	lastSeen: "2026-12-21T08:00:00Z",
	status: "unresolved",
	substatus: "new",
	project: { id: "7", slug: "app", name: "App" },
	...values,
});
const rule = (sentry: unknown) =>
	({
		connectionId: "sentry",
		options: { sourceConfig: { sentry } },
	}) as unknown as ForkAutomationRule;
const provider = (count: number) => {
	const limits: number[] = [];
	return {
		limits,
		sentry: {
			search: async (_id: string, _search: unknown, limit: number) => {
				limits.push(limit);
				return Array.from({ length: count }, (_, index) =>
					issue({ id: String(index) }),
				);
			},
		} as unknown as ForkSentryProvider,
	};
};

test("an error that comes back after a fix is a new event", () => {
	expect(
		forkSentryEvents([issue(), issue({ substatus: "regressed" })]).map(
			({ key, target }) => ({ key, target }),
		),
	).toEqual([
		{ key: "42", target: "42" },
		{ key: "42:regressed", target: "42" },
	]);
});

test("an event carries the error and a short summary for the agent", () => {
	const [event] = forkSentryEvents([issue()]);
	expect(event).toMatchObject({
		title: "APP-1A TypeError: total is undefined",
		url: "https://acme.sentry.io/issues/42/",
		sentry: { id: "42" },
	});
	expect(event?.context).toBe(`**APP-1A** TypeError: total is undefined

- where: cart.total
- project: App
- level: error (new)
- events: 3, users: 2
- first seen: 2026-12-20T08:00:00Z
- last seen: 2026-12-21T08:00:00Z
- link: https://acme.sentry.io/issues/42/`);
});

test("a search that matches too many errors stops instead of using a cut list", async () => {
	const { sentry, limits } = provider(301);
	await expect(
		forkReadSentryEvents(sentry, rule(FORK_SENTRY_DEFAULT_SEARCH)),
	).rejects.toThrow("Narrow the Sentry search to at most 300 errors.");
	expect(limits).toEqual([301]);
});

test("a rule without a Sentry search says what is missing", async () => {
	await expect(
		forkReadSentryEvents(provider(0).sentry, rule(undefined)),
	).rejects.toThrow("Choose which Sentry errors this automation reads.");
});
