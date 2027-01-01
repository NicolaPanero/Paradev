import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { ForkRepositoryRef } from "@superset/shared/fork-integrations";
import { drizzle } from "drizzle-orm/bun-sqlite";
import {
	type ForkFixturePull,
	forkBitbucketFixture,
} from "../../test/helpers/fork-bitbucket-fixture";
import type { HostDb } from "../db";
import { ensureForkTables } from "../db/fork-tables";
import type { GitCredentialProvider } from "../runtime/git";
import { ForkApi } from "./fork-api";
import { ForkScmProvider } from "./fork-scm";
import { ForkConnectionStore } from "./fork-store";

const repository: ForkRepositoryRef = {
	provider: "bitbucket",
	host: "bitbucket.org",
	owner: "team",
	name: "app",
};

function connected(pulls: ForkFixturePull[]) {
	const sqlite = new Database(":memory:");
	ensureForkTables(sqlite);
	const store = new ForkConnectionStore(
		drizzle(sqlite) as unknown as HostDb,
		"org",
	);
	const { id } = store.save(store.create("bitbucket", "token", null), {
		token: "test",
		email: "ada@example.test",
	});
	const fixture = forkBitbucketFixture(pulls);
	const api = new ForkApi(
		store,
		{} as GitCredentialProvider,
		fixture.transport,
	);
	return { id, scm: new ForkScmProvider(api), ...fixture };
}

test("a branch whose pull request was merged has no open one", async () => {
	const { id, scm } = connected([
		{ id: 1, branch: "fix/login", state: "MERGED" },
		{ id: 2, branch: "fix/login", state: "DECLINED" },
		{ id: 3, branch: "fix/other" },
	]);
	expect(await scm.forBranch(id, repository, "fix/login")).toBeNull();
	expect((await scm.forBranch(id, repository, "fix/other"))?.number).toBe(3);
	expect(
		await scm.forBranch(id, repository, "fix/other", "release"),
	).toBeNull();
});

test("a search with a filter keeps the chosen states", async () => {
	const { id, scm } = connected([
		{ id: 1, branch: "fix/login", state: "MERGED" },
		{ id: 2, branch: "fix/login" },
		{ id: 3, branch: "fix/login", state: "DECLINED" },
	]);
	const search = async (options: object) =>
		(
			await scm.searchBitbucket(id, repository, {
				page: 1,
				limit: 30,
				query: "login",
				...options,
			})
		).items.map((pr) => pr.number);
	expect(await search({})).toEqual([2]);
	expect(await search({ mergedOnly: true })).toEqual([1]);
	expect(await search({ includeClosed: true })).toEqual([3, 2, 1]);
});

test("many branches are looked up together, an open pull request first", async () => {
	const branches = Array.from(
		{ length: 90 },
		(_, i) => `feature/TEAM-${i}-a-long-name-that-fills-the-address-quickly`,
	);
	const { id, scm, requests } = connected([
		{ id: 1, branch: branches[0] ?? "" },
		{ id: 9, branch: branches[0] ?? "", state: "MERGED" },
		{ id: 4, branch: branches[89] ?? "", state: "MERGED" },
		{ id: 5, branch: branches[40] ?? "", state: "DECLINED" },
		{ id: 6, branch: "a branch of another person" },
	]);
	const found = await scm.forBranches(
		id,
		repository,
		branches.map((branch) => ({ branch, merged: true })),
	);
	expect([...found].map(([branch, pr]) => [branch, pr.number])).toEqual([
		[branches[0] ?? "", 1],
		[branches[89] ?? "", 4],
	]);
	expect(requests.length).toBeLessThan(10);
});
