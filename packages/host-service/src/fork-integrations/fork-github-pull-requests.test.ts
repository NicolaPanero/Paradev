import { afterEach, expect, test } from "bun:test";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { forkAutomationFixture } from "../../test/helpers/fork-automation-fixture";
import { forkJiraAutomations } from "../db/fork-schema";
import { pullRequests, workspaces } from "../db/schema";
import {
	type ForkAutomationDeps,
	forkAutomationRule,
	forkRunAutomationTick,
	forkSaveAutomationOptions,
} from "./fork-automation-engine";
import {
	type ForkAutomationRule,
	forkAutomationSources,
} from "./fork-automation-sources";
import { ForkConnectionStore } from "./fork-store";

const open: ReturnType<typeof forkAutomationFixture>[] = [];
afterEach(() => {
	for (const { sqlite } of open.splice(0)) sqlite.close();
});

let updatedAt = "2026-01-01T00:00:00Z";

function github(owner: string, respond: (path: string) => unknown = () => []) {
	const fixture = forkAutomationFixture({
		forkTransport: async (raw: string) => {
			const { pathname } = new URL(raw);
			if (pathname === "/user") return { login: "me" };
			const pull = pathname.match(/\/pulls\/(\d+)$/);
			const own = respond(pathname);
			if (own !== undefined || !pull) return own ?? [];
			return {
				number: Number(pull[1]),
				title: "Fix",
				body: null,
				state: "open",
				html_url: `https://github.com/${owner}/app/pull/${pull[1]}`,
				user: { login: "me" },
				head: { ref: "fix", sha: "abc", repo: null },
				base: { ref: "main" },
				updated_at: updatedAt,
			};
		},
	});
	open.push(fixture);
	const { db } = fixture;
	const store = new ForkConnectionStore(db, "org");
	store.save(store.create("github", "token", null), { token: "t" });
	const link = (number: number, values = {}) => {
		db.insert(pullRequests)
			.values({
				id: `pr-${number}`,
				projectId: "p",
				repoProvider: "github",
				repoOwner: owner,
				repoName: "app",
				prNumber: number,
				url: `https://github.com/${owner}/app/pull/${number}`,
				title: "Fix",
				state: "open",
				headBranch: "fix",
				headSha: "abc",
				createdAt: 500,
				...values,
			})
			.run();
		if (number !== 1) fixture.workspace(`w${number}`);
		db.update(workspaces)
			.set({ pullRequestId: `pr-${number}` })
			.where(eq(workspaces.id, number === 1 ? "w" : `w${number}`))
			.run();
	};
	const start = async (sourceKind: "pr_comments" | "ci_failure") => {
		forkSaveAutomationOptions(fixture.ctx, "rule", { sourceKind });
		const prompts: string[] = [];
		const deps: ForkAutomationDeps = {
			now: () => 1_000,
			sources: forkAutomationSources(fixture.ctx),
			launch: async (_rule, attempt) => {
				prompts.push(attempt.prompt);
				return { workspaceId: attempt.workspaceId ?? "", terminalId: "t" };
			},
		};
		await forkRunAutomationTick(fixture.ctx, deps);
		return prompts;
	};
	const rule = () =>
		forkAutomationRule(fixture.ctx, "rule") as ForkAutomationRule;
	return { ...fixture, link, start, rule };
}

const comment = (id: number, login: string, body: string, extra = {}) => ({
	id,
	user: { login },
	body,
	...extra,
});

test("a comment rule reads every kind of GitHub comment on a synced pull request", async () => {
	const { link, start } = github("kinds", (path) => {
		if (path.endsWith("/issues/1/comments"))
			return [comment(1, "ada", "Conversation"), comment(2, "me", "My reply")];
		if (path.endsWith("/pulls/1/comments"))
			return [comment(1, "ada", "On a line", { path: "a.ts", line: 3 })];
		if (path.endsWith("/pulls/1/reviews"))
			return [comment(1, "ada", "Summary"), comment(3, "bob", "")];
	});
	link(1);
	const [prompt, ...others] = await start("pr_comments");
	expect(others).toEqual([]);
	expect(prompt).toContain("ada:\nConversation");
	expect(prompt).toContain("ada on a.ts:3:\nOn a line");
	expect(prompt).toContain("ada:\nSummary");
	expect(prompt).not.toContain("My reply");
});

test("one unreadable pull request does not stop the rule on the others", async () => {
	const { link, start, rule } = github("partial", (path) => {
		if (path.endsWith("/pulls/1"))
			throw new TRPCError({ code: "NOT_FOUND", message: "Gone" });
		if (path.endsWith("/issues/2/comments")) return [comment(1, "ada", "Hi")];
	});
	link(1);
	link(2);
	expect(await start("pr_comments")).toHaveLength(1);
	expect(rule().error).toBe("Gone");
});

test("a rule that was already on records old comments of a pull request it never read", async () => {
	const comments = [comment(1, "ada", "Old")];
	const { link, start, db } = github("old", (path) =>
		path.endsWith("/issues/1/comments") ? comments : undefined,
	);
	db.update(forkJiraAutomations).set({ checkedAt: 900 }).run();
	link(1);
	expect(await start("pr_comments")).toEqual([]);
	comments.push(comment(2, "ada", "New"));
	updatedAt = "2026-01-01T01:00:00Z";
	const [prompt] = await start("pr_comments");
	expect(prompt).toContain("New");
	expect(prompt).not.toContain("Old");
});

test("a failed-check rule starts from the checks the GitHub sync stored", async () => {
	const { link, start } = github("checks");
	link(1, {
		checksStatus: "failure",
		checksJson: JSON.stringify([
			{ name: "Lint", status: "success", url: null },
			{ name: "Test", status: "failure", url: "https://ci.test/1" },
		]),
	});
	link(2, { state: "merged", checksStatus: "failure" });
	const [prompt, ...others] = await start("ci_failure");
	expect(others).toEqual([]);
	expect(prompt).toContain("- Test https://ci.test/1");
	expect(prompt).not.toContain("Lint");
});
