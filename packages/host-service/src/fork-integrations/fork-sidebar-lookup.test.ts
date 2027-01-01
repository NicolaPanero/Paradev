import { afterEach, expect, test } from "bun:test";
import {
	type ForkFixturePull,
	forkBitbucketFixture,
} from "../../test/helpers/fork-bitbucket-fixture";
import type { HostDb } from "../db";
import { forkWorkspacePullRequests } from "../db/fork-schema";
import { ensureForkTables } from "../db/fork-tables";
import * as schema from "../db/schema";
import { createTestDb } from "../trpc/router/pull-requests/shared/test-db";
import type { HostServiceContext } from "../types";
import { forkDiscoverPullRequests } from "./fork-sidebar-pull-requests";
import { ForkConnectionStore } from "./fork-store";

const MINUTE = 60_000;
const databases: HostDb[] = [];
afterEach(() => {
	for (const db of databases.splice(0)) db.$client.close();
});

function sidebar(
	workspaces: (Partial<typeof schema.workspaces.$inferInsert> & {
		id: string;
	})[],
	pulls: ForkFixturePull[] = [],
) {
	const db = createTestDb();
	databases.push(db);
	ensureForkTables(db.$client);
	db.insert(schema.projects)
		.values([
			{ id: "app", repoPath: "/app" },
			{ id: "site", repoPath: "/site" },
		])
		.run();
	for (const workspace of workspaces)
		db.insert(schema.workspaces)
			.values({
				projectId: "app",
				branch: `feature/${workspace.id}`,
				worktreePath: `/worktrees/${workspace.id}`,
				...workspace,
			})
			.run();
	const store = new ForkConnectionStore(db, "org");
	const account = store.save(
		{ ...store.create("bitbucket", "token", null), state: "connected" },
		{ token: "test", email: "ada@example.test" },
	);
	const fixture = forkBitbucketFixture(pulls);
	const gitReads: string[] = [];
	const ctx = {
		db,
		organizationId: "org",
		credentials: {},
		forkTransport: fixture.transport,
		git: async (path: string) => ({
			getRemotes: async () => {
				gitReads.push(path);
				return [
					{
						name: "origin",
						refs: { fetch: `git@bitbucket.org:team${path}.git` },
					},
				];
			},
		}),
	} as unknown as HostServiceContext;
	const ids = workspaces.map((workspace) => workspace.id);
	return {
		...fixture,
		gitReads,
		store,
		account,
		find: (now: number) => forkDiscoverPullRequests(ctx, ids, now),
		linked: () =>
			Object.fromEntries(
				db
					.select()
					.from(forkWorkspacePullRequests)
					.all()
					.map((row) => [row.workspaceId, row.pullRequest.number]),
			),
	};
}

test("25 workspaces of a repository cost one git read and one search for each state", async () => {
	const { find, requests, gitReads, linked } = sidebar(
		Array.from({ length: 25 }, (_, i) => ({ id: `ws-${i}` })),
		[{ id: 4, branch: "feature/ws-4" }],
	);
	await find(Date.now());
	expect(gitReads).toEqual(["/app"]);
	expect(requests).toHaveLength(2);
	expect(linked()).toEqual({ "ws-4": 4 });
});

test("a workspace is looked up again only after five minutes", async () => {
	const { find, requests } = sidebar([{ id: "ws" }]);
	const start = Date.now();
	await find(start);
	const first = requests.length;
	await find(start + 4 * MINUTE);
	expect(requests).toHaveLength(first);
	await find(start + 6 * MINUTE);
	expect(requests).toHaveLength(first * 2);
});

test("a merged pull request belongs to its worktree, not to the main folder", async () => {
	const { find, linked } = sidebar(
		[
			{ id: "worktree", branch: "fix/login" },
			{ id: "main", branch: "develop", type: "local" },
			{ id: "archived", branch: "fix/old", archivedAt: 1 },
		],
		[
			{ id: 1, branch: "fix/login", state: "MERGED" },
			{ id: 2, branch: "develop", state: "MERGED" },
			{ id: 3, branch: "fix/old" },
		],
	);
	await find(Date.now());
	expect(linked()).toEqual({ worktree: 1 });
});

test("many promotions of the main folder never hide the pull request of a worktree", async () => {
	const { find, linked } = sidebar(
		[
			{ id: "main", branch: "develop", type: "local" },
			{ id: "worktree", branch: "fix/login" },
		],
		[
			{ id: 1, branch: "fix/login", state: "MERGED" },
			...Array.from({ length: 60 }, (_, i) => ({
				id: 100 + i,
				branch: "develop",
				state: "MERGED" as const,
			})),
		],
	);
	await find(Date.now());
	expect(linked()).toEqual({ worktree: 1 });
});

test("a repository that cannot be read does not hide the others", async () => {
	const { find, service, linked } = sidebar(
		[{ id: "ws" }, { id: "other", projectId: "site", branch: "feature/other" }],
		[{ id: 7, branch: "feature/other" }],
	);
	service.missing = "/team/app/";
	await find(Date.now());
	expect(linked()).toEqual({ other: 7 });
});

test("a refused login stops the lookups for an hour and is shown on the account", async () => {
	const { find, requests, service, store, account, linked } = sidebar(
		[{ id: "ws" }, { id: "other", projectId: "site", branch: "feature/other" }],
		[{ id: 7, branch: "feature/ws" }],
	);
	service.refuses = true;
	const start = Date.now();
	await find(start);
	const searches = () =>
		requests.filter((url) => url.pathname.endsWith("/pullrequests")).length;
	expect(searches()).toBe(1);
	expect(store.get(account.id)?.connection.state).toBe("expired");
	await find(start + 30 * MINUTE);
	expect(searches()).toBe(1);
	service.refuses = false;
	await find(start + 65 * MINUTE);
	expect(linked()).toEqual({ ws: 7 });
	expect(store.get(account.id)?.connection.state).toBe("connected");
});
