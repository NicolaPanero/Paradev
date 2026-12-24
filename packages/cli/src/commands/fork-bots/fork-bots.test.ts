import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { withLocalHostService } from "../../lib/host/test-helpers";
import ask from "./ask/command";
import delegate from "./delegate/command";
import work from "./work/command";

const botDelegate = mock(async () => ({ id: "work-1" }));
const botAsk = mock(async () => ({ id: "question-1" }));
const botOwnWork = mock(async () => [
	{ id: "work-1", state: "finished", title: "Fix the date" },
]);
withLocalHostService("org-1", {
	"forkTasks.botDelegate": botDelegate as never,
	"forkTasks.botAsk": botAsk as never,
	"forkTasks.botOwnWork": botOwnWork as never,
});

const saved = process.env.SUPERSET_WORKSPACE_ID;

function invoke(
	command: { run: (input: never) => unknown },
	options: Record<string, unknown> = {},
) {
	return command.run({
		ctx: { config: { organizationId: "org-1" }, bearer: "bearer" },
		args: {},
		options,
		signal: new AbortController().signal,
	} as never) as Promise<{ message: string }>;
}

beforeEach(() => {
	process.env.SUPERSET_WORKSPACE_ID = "home";
});

afterEach(() => {
	if (saved === undefined) delete process.env.SUPERSET_WORKSPACE_ID;
	else process.env.SUPERSET_WORKSPACE_ID = saved;
});

test("a bot gives work away from the workspace it runs in", async () => {
	await invoke(delegate, { project: "p", title: "Fix it", prompt: " Do it " });
	expect(botDelegate).toHaveBeenLastCalledWith({
		workspaceId: "home",
		projectId: "p",
		title: "Fix it",
		prompt: "Do it",
	});
});

test("work without a prompt is refused before it starts", async () => {
	await expect(
		invoke(delegate, { project: "p", title: "Fix it" }),
	).rejects.toThrow("No prompt");
});

test("a question goes out with its options", async () => {
	await invoke(ask, { question: "Now?", option: ["Yes", "No"] });
	expect(botAsk).toHaveBeenLastCalledWith({
		workspaceId: "home",
		question: "Now?",
		options: ["Yes", "No"],
	});
});

test("the list shows each work with its ID and state", async () => {
	expect((await invoke(work)).message).toBe("work-1  finished  Fix the date");
});
