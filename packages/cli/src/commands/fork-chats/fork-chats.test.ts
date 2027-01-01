import { afterAll, beforeEach, expect, mock, test } from "bun:test";
import { invokeCommand } from "../../lib/fork/test-helpers";
import { withLocalHostService } from "../../lib/host/test-helpers";
import find from "./find/command";
import move from "./move/command";
import open from "./open/command";

const chat = {
	agent: "claude",
	sessionId: "chat-1",
	title: null,
	preview: "Fix the\n cart total",
	timestamp: "2027-01-04T10:00:00Z",
	updatedAt: "2027-01-04T11:00:00Z",
	cwd: "/code/shop",
	gitBranch: "main",
	model: null,
	accountSelection: "/claude/work",
	folder: "/code/shop",
	workspaceId: "w-1",
	terminalId: null,
};
const externalSessions = mock(async (_input: unknown) => [
	chat,
	{ ...chat, agent: "codex", sessionId: "chat-2", preview: "Cart colors" },
	{
		...chat,
		sessionId: "chat-3",
		preview: "Read the logs",
		accountSelection: null,
	},
]);
const agentOpenChat = mock(async (_input: unknown) => ({
	state: "resumed",
	agent: "Claude",
}));
const agentMoveChat = mock(
	async (_input: unknown): Promise<Record<string, unknown>> => ({
		state: "moved",
		agent: "Codex",
	}),
);
withLocalHostService("org-1", {
	"sessionTransfer.externalSessions": externalSessions,
	"sessionTransfer.agentOpenChat": agentOpenChat,
	"sessionTransfer.agentMoveChat": agentMoveChat,
	"project.list": () => [{ id: "p-shop", name: "Shop" }],
	"settings.agentConfigs.list": () => [
		{ id: "a-claude", presetId: "claude", command: "claude", label: "Claude" },
		{ id: "a-codex", presetId: "codex", command: "codex", label: "Codex" },
	],
	"agents.accountOptions": ({ agent }) => [
		{ selection: `/${agent}/work`, label: "Work", alias: "Work" },
	],
});

const PLACE = ["SUPERSET_WORKSPACE_ID", "SUPERSET_TERMINAL_ID"] as const;
const saved = PLACE.map((key) => [key, process.env[key]] as const);
afterAll(() => {
	for (const [key, value] of saved)
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
});
beforeEach(() => {
	process.env.SUPERSET_WORKSPACE_ID = "here";
	process.env.SUPERSET_TERMINAL_ID = "this-chat";
});

test("a chat is found by words of its first message", async () => {
	const { data } = await invokeCommand<unknown[]>(
		find,
		{ limit: 20 },
		{ text: "CART total" },
	);
	expect(externalSessions).toHaveBeenLastCalledWith({ workspaceId: "here" });
	expect(data).toEqual([
		{
			id: "chat-1",
			agent: "claude",
			account: "Work",
			title: "Fix the cart total",
			updatedAt: "2027-01-04T11:00:00Z",
			branch: "main",
			folder: "/code/shop",
			workspaceId: "w-1",
			isOpen: false,
		},
	]);
	const codex = await invokeCommand<{ id: string }[]>(find, {
		project: "shop",
		agent: "codex",
		limit: 20,
	});
	expect(externalSessions).toHaveBeenLastCalledWith({ projectId: "p-shop" });
	expect(codex.data.map(({ id }) => id)).toEqual(["chat-2"]);
});

test("a chat opens again with the agent it had", async () => {
	const { message } = await invokeCommand(
		open,
		{ prompt: "Go on" },
		{ chat: "chat-1" },
	);
	expect(agentOpenChat).toHaveBeenLastCalledWith({
		workspaceId: "here",
		chatId: "chat-1",
		prompt: "Go on",
	});
	expect(message).toBe("The chat goes on with Claude.");
});

test("the chat in which the command runs moves to another agent, after its answer", async () => {
	agentMoveChat.mockResolvedValueOnce({ state: "scheduled", agent: "Codex" });
	const { data } = await invokeCommand<{ next: string }>(move, {
		to: "codex",
		account: "work",
		prompt: "Finish the tests",
	});
	expect(agentMoveChat).toHaveBeenLastCalledWith({
		workspaceId: "here",
		terminalId: "this-chat",
		agent: "a-codex",
		accountSelection: "/codex/work",
		prompt: "Finish the tests",
	});
	expect(data.next).toContain("opens by itself when this answer ends");

	delete process.env.SUPERSET_TERMINAL_ID;
	await expect(invokeCommand(move, { to: "codex" })).rejects.toThrow(
		"not a chat of the app",
	);
});

test("a chat that cannot be copied fails, and text is only offered", async () => {
	agentMoveChat.mockResolvedValueOnce({
		state: "refused",
		agent: "Codex",
		reason: "the chat is too long",
	});
	await expect(
		invokeCommand(move, { to: "codex" }, { chat: "chat-1" }),
	).rejects.toMatchObject({
		message: "The chat did not move to Codex: the chat is too long",
		suggestion: expect.stringContaining("--as-text"),
	});
	expect(agentMoveChat).toHaveBeenLastCalledWith({
		workspaceId: "here",
		chatId: "chat-1",
		agent: "a-codex",
	});
});
