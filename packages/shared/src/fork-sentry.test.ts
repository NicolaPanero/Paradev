import { expect, test } from "bun:test";
import {
	FORK_SENTRY_DEFAULT_FILTERS,
	FORK_SENTRY_DEFAULT_SEARCH,
	forkSentryQuery,
} from "./fork-integrations";

test("the default search reads every unresolved error that is not ongoing", () => {
	expect(FORK_SENTRY_DEFAULT_SEARCH.query).toBe(
		"is:unresolved !is:ongoing level:[fatal, error]",
	);
});

test.each([
	[{ kinds: ["new"] as const }, "is:unresolved is:new level:[fatal, error]"],
	[
		{ kinds: ["regressed", "new"] as const },
		"is:unresolved !is:ongoing !is:escalating level:[fatal, error]",
	],
	[{ kinds: [] }, "is:unresolved level:[fatal, error]"],
	[{ levels: ["error"] as const }, "is:unresolved !is:ongoing level:error"],
	[{ levels: [] }, "is:unresolved !is:ongoing"],
	[
		{ minEvents: 5 },
		"is:unresolved !is:ongoing level:[fatal, error] timesSeen:>=5",
	],
])("filters %j become a Sentry query", (filters, query) => {
	expect(
		forkSentryQuery({
			...FORK_SENTRY_DEFAULT_FILTERS,
			...filters,
		} as typeof FORK_SENTRY_DEFAULT_FILTERS),
	).toBe(query);
});
