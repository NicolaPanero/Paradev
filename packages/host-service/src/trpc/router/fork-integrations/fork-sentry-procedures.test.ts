import { afterEach, expect, setSystemTime, test } from "bun:test";
import { FORK_SENTRY_DEFAULT_SEARCH } from "@superset/shared/fork-integrations";
import {
	forkSentryFixture,
	sentryIssueFixture,
} from "../../../../test/helpers/fork-sentry-fixture";
import type { HostServiceContext } from "../../../types";
import { forkConnectionsRouter, forkTasksRouter } from "./fork-integrations";

afterEach(() => {
	setSystemTime();
});

const authenticated = (ctx: HostServiceContext, values = {}) => ({
	...ctx,
	isAuthenticated: true,
	...values,
});

test("the preview counts the matches and those of the last week", async () => {
	setSystemTime(new Date("2026-12-23T12:00:00Z"));
	const { ctx, account, calls } = forkSentryFixture(() =>
		Array.from({ length: 10 }, (_, day) =>
			sentryIssueFixture({
				id: String(day),
				firstSeen: `2026-12-${22 - day}T12:00:00Z`,
			}),
		),
	);
	const preview = await forkTasksRouter
		.createCaller(authenticated(ctx))
		.sentryPreview({
			connectionId: account.id,
			search: FORK_SENTRY_DEFAULT_SEARCH,
		});
	expect(preview.items).toHaveLength(8);
	expect(preview).toMatchObject({ total: 10, more: false, week: 7 });
	expect(calls).toHaveLength(1);
});

test("a remote caller cannot read Sentry through this computer", async () => {
	const { ctx, account } = forkSentryFixture(() => []);
	await expect(
		forkTasksRouter
			.createCaller(authenticated(ctx, { isLocalCaller: false }))
			.sentryProjects({ connectionId: account.id }),
	).rejects.toMatchObject({ code: "FORBIDDEN" });
});

const organization = (id: string, slug: string) => ({
	id,
	slug,
	name: slug,
	links: { regionUrl: "https://us.sentry.io" },
});

test("a Sentry token is saved with its organization and the address of its region", async () => {
	const { ctx, store, calls } = forkSentryFixture((url) =>
		url.pathname.endsWith("/issues/")
			? []
			: url.pathname.endsWith("/organizations/")
				? [organization("2", "beta")]
				: organization("2", "beta"),
	);
	const saved = await forkConnectionsRouter
		.createCaller(authenticated(ctx))
		.saveToken({ provider: "sentry", token: "new" });
	expect(saved).toMatchObject({
		state: "connected",
		site: "https://us.sentry.io",
		identity: { id: "2", login: "beta" },
	});
	expect(store.get(saved.id)?.secret?.token).toBe("new");
	expect(calls.every((call) => call.authorization === "Bearer new")).toBe(true);
});

test("a token of another organization does not replace the account", async () => {
	const { ctx, store, account } = forkSentryFixture(() =>
		organization("2", "beta"),
	);
	await expect(
		forkConnectionsRouter.createCaller(authenticated(ctx)).saveToken({
			id: account.id,
			provider: "sentry",
			token: "new",
			organization: "beta",
		}),
	).rejects.toThrow("Add another account for a different Sentry organization");
	expect(store.get(account.id)?.secret?.token).toBe("fixture");
});
