import { expect, test } from "bun:test";
import type {
	ForkConnection,
	ForkSentrySearch,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import { sentryIssueFixture } from "../../test/helpers/fork-sentry-fixture";
import type { ForkApi } from "./fork-api";
import { ForkSentryProvider } from "./fork-sentry";

function fixture(
	respond: (url: URL, onHeaders?: (headers: Headers) => void) => unknown,
) {
	const calls: URL[] = [];
	const sentry = new ForkSentryProvider({
		connection: () =>
			({
				provider: "sentry",
				site: "https://us.sentry.io",
				identity: { login: "acme" },
			}) as ForkConnection,
		request: async (
			_id: string,
			path: string,
			_method: string,
			_body: unknown,
			onHeaders?: (headers: Headers) => void,
		) => {
			const url = new URL(path, "https://us.sentry.io");
			calls.push(url);
			return respond(url, onHeaders);
		},
	} as unknown as ForkApi);
	return { sentry, calls };
}

const search: ForkSentrySearch = {
	projects: [],
	environments: [],
	query: "is:unresolved",
	filters: null,
};
const refuse =
	(code: TRPCError["code"], message: string = code) =>
	() => {
		throw new TRPCError({ code, message });
	};

test("a search reads the newest matches of the chosen projects, page after page", async () => {
	const { sentry, calls } = fixture((url, onHeaders) => {
		const first = !url.searchParams.has("cursor");
		onHeaders?.(
			new Headers({
				link: `<https://us.sentry.io/a>; rel="previous"; results="false"; cursor="0:0:1", <https://us.sentry.io/b>; rel="next"; results="${first}"; cursor="0:100:0"`,
			}),
		);
		return [sentryIssueFixture({ id: first ? "1" : "2" })];
	});
	const issues = await sentry.search("sentry", {
		...search,
		projects: ["app", "api"],
		environments: ["production"],
	});
	expect(issues.map((issue) => issue.id)).toEqual(["1", "2"]);
	expect(calls).toHaveLength(2);
	const [first, second] = calls;
	expect(first?.pathname).toBe("/organizations/acme/issues/");
	expect([...(first?.searchParams ?? [])]).toEqual([
		["query", "is:unresolved"],
		["sort", "new"],
		["statsPeriod", "14d"],
		["limit", "100"],
		["project", "app"],
		["project", "api"],
		["environment", "production"],
	]);
	expect(second?.searchParams.get("cursor")).toBe("0:100:0");
});

test("a search without a project reads all of them", async () => {
	const { sentry, calls } = fixture(() => []);
	await sentry.search("sentry", search);
	expect(calls[0]?.searchParams.getAll("project")).toEqual(["-1"]);
});

test("counts and dates cover the whole life of an error, not the days of the search", async () => {
	const { sentry } = fixture(() => [
		sentryIssueFixture({
			lifetime: {
				count: "900",
				userCount: 40,
				firstSeen: "2024-01-02T00:00:00Z",
				lastSeen: "2026-12-22T00:00:00Z",
			},
		}),
	]);
	const [issue] = await sentry.search("sentry", search);
	expect(issue).toMatchObject({
		count: 900,
		userCount: 40,
		firstSeen: "2024-01-02T00:00:00Z",
		lastSeen: "2026-12-22T00:00:00Z",
	});
});

test.each([
	["FORBIDDEN", "This account cannot read one of the chosen Sentry projects"],
	["NOT_FOUND", "Sentry no longer has one of the chosen environments"],
	["BAD_REQUEST", "Invalid query from Sentry"],
] as const)("a search refused with %s says what to change", async (code, message) => {
	const { sentry } = fixture(refuse(code, "Invalid query from Sentry"));
	await expect(
		sentry.search("sentry", { ...search, projects: ["app"] }),
	).rejects.toMatchObject({ code, message });
});

test("only the projects the account can read are offered", async () => {
	const { sentry } = fixture(() => [
		{
			id: "7",
			slug: "app",
			name: "App",
			platform: "java",
			environments: ["production"],
			hasAccess: true,
		},
		{ id: "8", slug: "secret", name: "Secret", hasAccess: false },
	]);
	expect(await sentry.projects("sentry")).toEqual([
		{
			id: "7",
			slug: "app",
			name: "App",
			platform: "java",
			environments: ["production"],
		},
	]);
});

test("saved views name their projects, with the user's own views first", async () => {
	const view = (name: string, projects: number[], query = "is:new") => ({
		id: name,
		name,
		query,
		projects,
		environments: [],
	});
	const { sentry } = fixture((url) => {
		if (url.pathname.endsWith("/projects/"))
			return [{ id: "7", slug: "app", name: "App" }];
		return url.searchParams.get("createdBy") === "me"
			? [view("Mine", [7])]
			: [view("Team", [-1], " "), view("Closed to me", [9])];
	});
	expect(await sentry.views("sentry")).toEqual([
		{
			id: "Mine",
			name: "Mine",
			query: "is:new",
			projects: ["app"],
			environments: [],
			mine: true,
		},
		{
			id: "Team",
			name: "Team",
			query: "is:unresolved",
			projects: [],
			environments: [],
			mine: false,
		},
	]);
});

test("a Sentry without saved views has none", async () => {
	const { sentry } = fixture(refuse("NOT_FOUND"));
	expect(await sentry.views("sentry")).toEqual([]);
});

test.each([
	["42", "42"],
	[" APP-1A ", "APP-1A"],
	["https://acme.sentry.io/issues/42/?project=7#stack", "42"],
	["https://sentry.io/organizations/acme/issues/42/events/latest/", "42"],
])("the error %s is found", async (reference, key) => {
	const { sentry, calls } = fixture(() => sentryIssueFixture());
	expect((await sentry.issue("sentry", reference)).shortId).toBe("APP-1A");
	expect(calls[0]?.pathname).toBe(`/organizations/acme/issues/${key}/`);
});

test("text that is not an error is refused before a request", async () => {
	const { sentry, calls } = fixture(() => null);
	await expect(sentry.issue("sentry", "../../users/1")).rejects.toMatchObject({
		code: "BAD_REQUEST",
	});
	expect(calls).toEqual([]);
});

test("the report reads the latest event of the error", async () => {
	const { sentry, calls } = fixture(() => ({ entries: [] }));
	expect(await sentry.report("sentry", "42")).toBe(
		"This event has no stack trace.",
	);
	expect(calls[0]?.pathname).toBe(
		"/organizations/acme/issues/42/events/latest/",
	);
});
