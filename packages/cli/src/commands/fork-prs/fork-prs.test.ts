import { afterAll, beforeEach, expect, mock, test } from "bun:test";
import { invokeCommand } from "../../lib/fork/test-helpers";
import { withLocalHostService } from "../../lib/host/test-helpers";
import comment from "./comment/command";
import comments from "./comments/command";
import create from "./create/command";
import resolve from "./resolve/command";
import update from "./update/command";
import view from "./view/command";

const PR = {
	number: 7,
	title: "Fix login",
	state: "open",
	from: "feature",
	into: "main",
	url: "https://bitbucket.org/team/app/pull-requests/7",
	description: "Why",
	reviewers: [{ name: "Bob", state: "pending" }],
	checks: [{ name: "Build", state: "FAILED", url: null }],
};
const agentPullRequest = mock(async (_input: unknown) => PR);
const agentOpenPullRequest = mock(async (_input: unknown) => ({
	...PR,
	created: false,
}));
const agentEditPullRequest = mock(async (_input: unknown) => PR);
const agentReview = mock(async (_input: unknown) => ({ number: 7 }));
withLocalHostService("org-1", {
	"forkScm.agentPullRequest": agentPullRequest,
	"forkScm.agentOpenPullRequest": agentOpenPullRequest,
	"forkScm.agentEditPullRequest": agentEditPullRequest,
	"forkScm.agentReview": agentReview,
	"forkScm.agentPullRequestComments": () => ({
		number: 7,
		more: false,
		comments: [
			{ id: "1", author: "Bob", body: "Why?", createdAt: "a", resolved: true },
			{ id: "2", author: "Ann", body: "Done", createdAt: "b", parentId: "1" },
			{ id: "3", author: "Bob", body: "And this?", createdAt: "c" },
		],
	}),
});

const saved = process.env.SUPERSET_WORKSPACE_ID;
afterAll(() => {
	if (saved === undefined) delete process.env.SUPERSET_WORKSPACE_ID;
	else process.env.SUPERSET_WORKSPACE_ID = saved;
});
beforeEach(() => {
	process.env.SUPERSET_WORKSPACE_ID = "here";
});

test("the pull request of the workspace is read, or the one with this number", async () => {
	const { message } = await invokeCommand(view);
	expect(agentPullRequest).toHaveBeenLastCalledWith({ workspaceId: "here" });
	expect(message).toContain("Check Build: FAILED");
	await invokeCommand(view, { workspace: "there" }, { number: "#12" });
	expect(agentPullRequest).toHaveBeenLastCalledWith({
		workspaceId: "there",
		number: 12,
	});
	await expect(invokeCommand(view, {}, { number: "main" })).rejects.toThrow(
		'"main" is not a pull request number',
	);
	delete process.env.SUPERSET_WORKSPACE_ID;
	await expect(invokeCommand(view)).rejects.toThrow("No workspace");
});

test("the open threads leave out a closed one with its answers", async () => {
	const { data } = await invokeCommand<{ comments: { id: string }[] }>(
		comments,
		{
			open: true,
		},
	);
	expect(data.comments.map(({ id }) => id)).toEqual(["3"]);
});

test("a pull request that is already open is said, not created twice", async () => {
	const { message } = await invokeCommand(create, {
		title: "Fix login",
		body: "Why",
	});
	expect(agentOpenPullRequest).toHaveBeenLastCalledWith({
		workspaceId: "here",
		title: "Fix login",
		description: "Why",
	});
	expect(message).toContain("already open");
	await invokeCommand(update, { draft: false }, { number: "7" });
	expect(agentEditPullRequest).toHaveBeenLastCalledWith({
		workspaceId: "here",
		number: 7,
		draft: false,
	});
});

test("a comment goes on a line, and a thread closes and opens again", async () => {
	await invokeCommand(comment, { body: "Why?", path: "src/a.ts", line: 3 });
	expect(agentReview).toHaveBeenLastCalledWith({
		workspaceId: "here",
		review: { action: "comment", body: "Why?", path: "src/a.ts", line: 3 },
	});
	await expect(invokeCommand(comment, { body: " " })).rejects.toThrow(
		"No text",
	);
	await invokeCommand(resolve, { undo: true, pr: 7 }, { comment: "1" });
	expect(agentReview).toHaveBeenLastCalledWith({
		workspaceId: "here",
		number: 7,
		review: { action: "unresolve", commentId: "1" },
	});
});
