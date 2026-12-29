import { afterEach, expect, test } from "bun:test";
import { FORK_JIRA_KEEP } from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { forkAutomationFixture } from "../../test/helpers/fork-automation-fixture";
import {
	forkExternalTaskLinks,
	forkWorkspacePullRequests,
} from "../db/fork-schema";
import { pullRequests, workspaces } from "../db/schema";
import { forkCheckJiraMerges, forkFollowAppMerge } from "./fork-jira-merge";
import { forkSetJiraStatusMapping } from "./fork-jira-status-mapping";
import { forkAdvanceTask, forkLinkTask } from "./fork-jira-workflow";
import { ForkConnectionStore } from "./fork-store";

const open: ReturnType<typeof forkAutomationFixture>[] = [];
afterEach(() => {
	for (const { sqlite } of open.splice(0)) sqlite.close();
});

const PR_URL = "https://bitbucket.org/team/app/pull-requests/7";

function jira(transition: { to: string; required?: boolean } = { to: "9" }) {
	const state = { status: "2", category: "indeterminate", offline: false };
	const moved: string[] = [];
	const fixture = forkAutomationFixture({
		forkTransport: async (raw: string, init: RequestInit = {}) => {
			const url = new URL(raw);
			if (url.host === "api.bitbucket.org")
				return {
					id: 7,
					title: "Fix",
					state: "MERGED",
					author: { display_name: "Ada" },
					source: { branch: { name: "fix" }, commit: { hash: "a" } },
					destination: { branch: { name: "main" } },
					updated_on: "2026-01-01T00:00:00Z",
					links: { html: { href: PR_URL } },
				};
			if (url.host === "api.github.com")
				return {
					number: 8,
					merged_at: "2026-01-01T00:00:00Z",
					state: "closed",
					html_url: "https://github.com/team/app/pull/8",
					user: { login: "ada" },
					head: { ref: "fix", sha: "a", repo: null },
					base: { ref: "main" },
				};
			if (state.offline) throw new TRPCError({ code: "BAD_GATEWAY" });
			if (url.pathname.endsWith("/field")) return [];
			if (init.method === "POST") {
				moved.push(transition.to);
				state.status = transition.to;
				return undefined;
			}
			if (url.pathname.endsWith("/transitions"))
				return {
					transitions: [
						{
							id: "t",
							to: { id: transition.to, name: "Target" },
							fields: transition.required ? { x: { required: true } } : {},
						},
					],
				};
			return {
				id: "1",
				key: "APP-1",
				fields: {
					summary: "Task",
					status: {
						id: state.status,
						name: `Status ${state.status}`,
						statusCategory: { key: state.category },
					},
				},
			};
		},
	});
	open.push(fixture);
	const { db, ctx } = fixture;
	const store = new ForkConnectionStore(db, "org");
	const account = (provider: "jira" | "bitbucket" | "github") => {
		const created = store.create(
			provider,
			"token",
			provider === "jira" ? "https://one.atlassian.net" : null,
		);
		store.save(created, { token: "t", email: "qa@example.test" });
		return created.id;
	};
	const connectionId = account("jira");
	const task = {
		connectionId,
		taskId: "1",
		key: "APP-1",
		title: "Task",
		url: "https://one.atlassian.net/browse/APP-1",
	};
	forkLinkTask(ctx, "w", task);
	forkSetJiraStatusMapping(ctx, {
		connectionId,
		projectKey: "APP",
		progressStatusId: null,
		reviewStatusId: null,
		events: { link: FORK_JIRA_KEEP, automation: "9", merge: "9" },
	});
	const openPr = (value?: string) => {
		if (value) db.update(forkExternalTaskLinks).set({ openPrUrl: value }).run();
		return db.select().from(forkExternalTaskLinks).get()?.openPrUrl;
	};
	const github = (state_: string) => {
		db.insert(pullRequests)
			.values({
				id: "native",
				projectId: "p",
				repoProvider: "github",
				repoOwner: "team",
				repoName: "app",
				prNumber: 8,
				url: "https://github.com/team/app/pull/8",
				title: "Fix",
				state: state_,
				headBranch: "fix",
				headSha: "a",
			})
			.run();
		db.update(workspaces).set({ pullRequestId: "native" }).run();
	};
	return { ...fixture, state, moved, task, account, openPr, github };
}

test("an automation applies its chosen status to an issue already in progress", async () => {
	const { ctx, task, moved } = jira();
	expect(await forkAdvanceTask(ctx, task, "automation")).toEqual({
		outcome: "moved",
		status: "Target",
	});
	expect(moved).toEqual(["9"]);
});

test("an issue that does not move says why", async () => {
	const move = async (fixture: ReturnType<typeof jira>, category = "new") => {
		fixture.state.category = category;
		return forkAdvanceTask(fixture.ctx, fixture.task, "automation");
	};
	const status = "Status 2";
	expect(await move(jira(), "done")).toEqual({ outcome: "done", status });
	expect(await move(jira({ to: "5" }))).toEqual({
		outcome: "no_transition",
		status,
	});
	expect(await move(jira({ to: "9", required: true }))).toEqual({
		outcome: "needs_fields",
		status,
	});
	expect(await move(jira({ to: "2" }))).toEqual({
		outcome: "no_transition",
		status,
	});
});

test("a merge is kept until Jira answers", async () => {
	const { ctx, github, openPr, moved, state } = jira();
	github("merged");
	openPr("https://github.com/team/app/pull/8");
	state.offline = true;
	await forkCheckJiraMerges(ctx);
	expect(openPr()).toBe("https://github.com/team/app/pull/8");
	state.offline = false;
	await forkCheckJiraMerges(ctx);
	expect(moved).toEqual(["9"]);
	expect(openPr()).toBeNull();
});

test("a pull request in the merge queue still moves its issue after the merge", async () => {
	const { ctx, db, github, openPr, moved } = jira();
	github("queued");
	openPr("https://github.com/team/app/pull/8");
	await forkCheckJiraMerges(ctx);
	db.update(pullRequests).set({ state: "merged" }).run();
	await forkCheckJiraMerges(ctx);
	expect(moved).toEqual(["9"]);
});

test("a merge after the workspace was archived moves the issue", async () => {
	const { ctx, db, account, github, openPr, moved } = jira();
	account("github");
	github("open");
	openPr("https://github.com/team/app/pull/8");
	db.update(workspaces)
		.set({ archivedAt: 1 })
		.where(eq(workspaces.id, "w"))
		.run();
	await forkCheckJiraMerges(ctx);
	expect(moved).toEqual(["9"]);
});

test("a merge from the app moves the issue at once", async () => {
	const { ctx, db, account, moved } = jira();
	const repository = {
		provider: "bitbucket" as const,
		host: "bitbucket.org",
		owner: "team",
		name: "app",
	};
	const connectionId = account("bitbucket");
	db.insert(forkWorkspacePullRequests)
		.values({
			scope: "org",
			workspaceId: "w",
			pullRequest: {
				repository,
				connectionId,
				number: 7,
				title: "Fix",
				description: "",
				url: PR_URL,
				state: "open",
				author: "ada",
				sourceBranch: "fix",
				targetBranch: "main",
				headCommit: "a",
				updatedAt: "2026-01-01",
			},
		})
		.run();
	await forkFollowAppMerge(ctx, { connectionId, repository, number: 7 });
	expect(moved).toEqual(["9"]);
	expect(
		db.select().from(forkWorkspacePullRequests).get()?.pullRequest.state,
	).toBe("merged");
});
