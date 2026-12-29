import { afterAll, beforeEach, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	HostProcedureError,
	withLocalHostService,
} from "../../lib/host/test-helpers";
import comment from "./comment/command";
import createSubtask from "./create-subtask/command";
import issue from "./issue/command";
import move from "./move/command";
import update from "./update/command";

const APP_1 = {
	key: "APP-1",
	title: "Fix the cart",
	status: "To Do",
	url: "https://acme.atlassian.net/browse/APP-1",
	description: "Text",
};
const agentIssue = mock(async () => APP_1);
const agentComment = mock(async () => ({ key: "APP-1" }));
const agentStep = mock(async () => ({
	key: "APP-1",
	outcome: "started",
	status: "In Progress",
}));
const agentMove = mock(async () => ({
	key: "APP-1",
	outcome: "moved",
	status: "Done",
}));
const agentCreateSubtask = mock(async () => ({ ...APP_1, key: "APP-9" }));
withLocalHostService("org-1", {
	"forkTasks.agentIssue": agentIssue as never,
	"forkTasks.agentComment": agentComment as never,
	"forkTasks.agentStep": agentStep as never,
	"forkTasks.agentMove": agentMove as never,
	"forkTasks.agentCreateSubtask": agentCreateSubtask as never,
});

const folder = mkdtempSync(join(tmpdir(), "fork-jira-"));
const saved = process.env.SUPERSET_WORKSPACE_ID;
afterAll(() => {
	rmSync(folder, { recursive: true });
	if (saved === undefined) delete process.env.SUPERSET_WORKSPACE_ID;
	else process.env.SUPERSET_WORKSPACE_ID = saved;
});
beforeEach(() => {
	process.env.SUPERSET_WORKSPACE_ID = "here";
});

function invoke(
	command: { run: (input: never) => unknown },
	options: Record<string, unknown> = {},
) {
	return command.run({
		ctx: { config: { organizationId: "org-1" }, bearer: "" },
		args: { issue: "APP-1" },
		options,
		signal: new AbortController().signal,
	} as never) as Promise<{ message: string }>;
}

test("an issue is read for the workspace where the agent runs", async () => {
	const { message } = await invoke(issue);
	expect(agentIssue).toHaveBeenLastCalledWith({
		issue: "APP-1",
		workspaceId: "here",
	});
	expect(message).toContain("APP-1  To Do  Fix the cart");
});

test("the reason of a refusal reaches the agent", async () => {
	agentIssue.mockImplementationOnce(async () => {
		throw new HostProcedureError("FORBIDDEN", "Agents cannot use Jira");
	});
	await expect(invoke(issue)).rejects.toThrow("Agents cannot use Jira");
});

test("a long comment comes from a file, and an empty one is not sent", async () => {
	const bodyFile = join(folder, "comment.md");
	writeFileSync(bodyFile, "First line\n\nSecond line\n");
	await invoke(comment, { bodyFile });
	expect(agentComment).toHaveBeenLastCalledWith({
		issue: "APP-1",
		workspaceId: "here",
		body: "First line\n\nSecond line",
	});
	await expect(invoke(comment, { body: "  " })).rejects.toThrow("No text");
});

test("a move takes a status or a step, and says when nothing changed", async () => {
	expect(
		(await invoke(move, { to: "Done", field: ["Resolution=Won't = do"] }))
			.message,
	).toBe("APP-1 is now Done.");
	expect(agentMove).toHaveBeenLastCalledWith({
		issue: "APP-1",
		workspaceId: "here",
		to: "Done",
		fields: { Resolution: "Won't = do" },
	});
	expect((await invoke(move, { step: "progress" })).message).toBe(
		"APP-1 did not change: started, In Progress.",
	);
	await expect(invoke(move, { to: "Done", step: "progress" })).rejects.toThrow(
		"No status",
	);
});

test("a subtask goes out under its parent", async () => {
	await invoke(createSubtask, { title: "Read the cart", description: "Why" });
	expect(agentCreateSubtask).toHaveBeenLastCalledWith({
		issue: "APP-1",
		workspaceId: "here",
		title: "Read the cart",
		description: "Why",
	});
});

test("an update without changes stops before it reaches Jira", async () => {
	await expect(invoke(update)).rejects.toThrow("No change");
});
