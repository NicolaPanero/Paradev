import { expect, test } from "bun:test";
import { forkSentryTokenPage } from "./forkSentryTokenPage";

test.each([
	["", "https://sentry.io"],
	["https://us.sentry.io", "https://sentry.io"],
	[
		"https://sentry.example.com/organizations/acme",
		"https://sentry.example.com",
	],
	["javascript:alert(1)", "https://sentry.io"],
])("the token page for %p is on %s", (site, origin) => {
	expect(forkSentryTokenPage(site)).toBe(
		`${origin}/settings/account/api/auth-tokens/`,
	);
});
