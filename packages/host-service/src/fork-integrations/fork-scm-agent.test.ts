import { afterEach, expect, test } from "bun:test";
import { forkProviderFixture } from "../../test/helpers/fork-provider-fixture";
import type { HostDb } from "../db";
import { forkWorkspacePullRequests } from "../db/fork-schema";
import { ensureForkTables } from "../db/fork-tables";
import * as schema from "../db/schema";
import { createTestDb } from "../trpc/router/pull-requests/shared/test-db";
import type { HostServiceContext } from "../types";
import type { forkFetch } from "./fork-http";
import { forkLinkTask } from "./fork-jira-workflow";
import { forkAgentOpenPullRequest, forkAgentReview } from "./fork-scm-agent";
import { ForkConnectionStore } from "./fork-store";

const databases: HostDb[] = [];
afterEach(() => {
	for (const db of databases.splice(0)) db.$client.close();
});

/** A workspace on Bitbucket whose branch has no pull request. */
function bitbucketWorkspace() {
	const db = createTestDb();
	databases.push(db);
	ensureForkTables(db.$client);
	db.insert(schema.projects).values({ id: "app", repoPath: "/app" }).run();
	db.insert(schema.workspaces)
		.values({
			id: "ws",
			projectId: "app",
			branch: "feature",
			worktreePath: "/worktrees/ws",
		})
		.run();
	const service = forkProviderFixture();
	const transport = (async (url: string | URL, init?: RequestInit) =>
		(init?.method ?? "GET") === "GET" &&
		new URL(url).pathname.endsWith("/pullrequests")
			? { values: [] }
			: service.transport(url, init)) as typeof forkFetch;
	const url = "git@bitbucket.org:team/app.git";
	const ctx = {
		db,
		organizationId: "org",
		credentials: {},
		eventBus: { broadcastWorkspaceChanged() {} },
		forkTransport: transport,
		git: async () => ({
			raw: async () => "feature",
			getRemotes: async () => [
				{ name: "origin", refs: { fetch: url, push: url } },
			],
			push: async () => {},
		}),
	} as unknown as HostServiceContext;
	const store = new ForkConnectionStore(db, "org");
	const account = (
		provider: "bitbucket" | "jira",
		site: string | null,
		agentAccess: boolean,
	) =>
		store.save(
			{ ...store.create(provider, "token", site), agentAccess },
			{ token: provider, email: "ada@example.test" },
		);
	return { account, ctx, db, service, store };
}

test("an agent that opens a pull request moves issues only in a Jira open to agents", async () => {
	const { account, ctx, service, store } = bitbucketWorkspace();
	account("bitbucket", null, true);
	const jira = account("jira", "https://team.atlassian.net", false);
	forkLinkTask(ctx, "ws", {
		connectionId: jira.id,
		taskId: "10007",
		key: "APP-7",
		title: "Login fails",
		url: "https://team.atlassian.net/browse/APP-7",
	});
	const create = () =>
		forkAgentOpenPullRequest(ctx, {
			workspaceId: "ws",
			title: "Fix login",
			description: "",
			target: "main",
		});
	expect(await create()).toMatchObject({ number: 7, created: true });
	expect(service.calls.map(({ host }) => host)).not.toContain(
		"team.atlassian.net",
	);
	store.save({ ...jira, agentAccess: true });
	await create();
	expect(service.issues.get("jira")?.status).toBe("Code Review");
});

test("an agent never writes to the number of a pull request in another repository", async () => {
	const { account, ctx, db, service } = bitbucketWorkspace();
	const { id } = account("bitbucket", null, true);
	db.insert(forkWorkspacePullRequests)
		.values({
			scope: "org",
			workspaceId: "ws",
			pullRequest: {
				repository: {
					provider: "bitbucket",
					host: "bitbucket.org",
					owner: "original",
					name: "app",
				},
				connectionId: id,
				number: 85,
				title: "Of the original",
				description: "",
				url: "https://bitbucket.org/original/app/pull-requests/85",
				state: "open",
				author: "Ada",
				sourceBranch: "feature",
				targetBranch: "main",
				headCommit: "a".repeat(40),
				updatedAt: "2026-10-19T08:00:00Z",
			},
		})
		.run();
	await expect(
		forkAgentReview(
			ctx,
			{ workspaceId: "ws" },
			{ action: "comment", body: "Why?" },
		),
	).rejects.toThrow("no pull request yet");
	expect(service.calls.filter(({ method }) => method === "POST")).toEqual([]);
});
