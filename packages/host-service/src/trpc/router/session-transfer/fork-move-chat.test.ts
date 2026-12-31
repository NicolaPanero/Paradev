import { afterEach, beforeEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { approvalRequest, turn, waitFor } from "@superset/chat-runtime/testing";
import {
	CLAUDE_COPY,
	CODEX_CHAT,
	chatTransferFixture,
	WORKSPACE,
} from "../../../../test/helpers/fork-chat-transfer-fixture";
import { forkMoveTiming } from "./fork-move-chat";

const TERMINAL = "55555555-5555-4555-8555-555555555555";
const usual = { ...forkMoveTiming };
let computer: ReturnType<typeof chatTransferFixture>;
beforeEach(() => {
	Object.assign(forkMoveTiming, { pollMs: 5, settleMs: 5, modelMs: 1_000 });
	computer = chatTransferFixture();
});
afterEach(async () => {
	Object.assign(forkMoveTiming, usual);
	await computer.close();
});

const move = (input: Record<string, unknown> = {}) =>
	computer.caller.agentMoveChat({
		workspaceId: WORKSPACE,
		agent: "claude",
		...input,
	});
const claudeLaunches = () =>
	computer.launches.filter(({ harness }) => harness === "claude-acp");

/** Asks for the move in the Codex chat, which answers until `finish`. */
async function askToMove() {
	const { runtime, scripts, terminalAgentStore, repo } = computer;
	scripts["codex-acp"] = {
		start: [
			{
				kind: "session",
				session: { status: "idle", harnessSessionId: CODEX_CHAT },
			},
		],
		turns: [
			[
				{ kind: "turn", turn: turn("turn-1") },
				{ kind: "session", session: { status: "running" } },
				{ kind: "item", turnId: "turn-1", item: approvalRequest("ask-1") },
				{ kind: "turn", turn: turn("turn-1", { status: "completed" }) },
				{ kind: "session", session: { status: "idle" } },
			],
			[],
		],
	};
	const { sessionId } = runtime.commands.createSession({
		commandId: randomUUID(),
		scopeId: WORKSPACE,
		cwd: repo,
		harness: "codex-acp",
		agentConfigId: "codex-config",
		terminalId: TERMINAL,
		resume: { harnessSessionId: CODEX_CHAT },
	});
	terminalAgentStore.recordChatEvent({
		terminalId: TERMINAL,
		workspaceId: WORKSPACE,
		eventType: "Attached",
		agentId: "codex",
		agentSessionId: CODEX_CHAT,
		chatSessionId: sessionId,
		occurredAt: Date.now(),
	});
	const status = () => runtime.live.get(sessionId)?.state.status;
	await waitFor(() => status() === "idle");
	runtime.commands.prompt({
		commandId: randomUUID(),
		sessionId,
		clientId: randomUUID(),
		content: [{ type: "text", text: "Move this chat to Claude" }],
	});
	await waitFor(() => status() === "running");
	const asked = await move({ terminalId: TERMINAL });
	const finish = () =>
		runtime.commands.respondToApproval({
			commandId: randomUUID(),
			sessionId,
			approvalId: "ask-1",
			decision: { type: "accept" },
		});
	return { asked, finish, status };
}

test("a closed chat goes on with the other agent as a native copy, on a model it can run", async () => {
	computer.scripts["claude-acp"] = {
		start: [
			{
				kind: "session",
				session: {
					status: "idle",
					configOptions: [
						{
							id: "model",
							category: "model",
							label: "Model",
							currentValue: "gpt-of-codex",
							options: [
								{ id: "opus", label: "Opus" },
								{ id: "sonnet", label: "Sonnet" },
							],
						},
					],
				},
			},
		],
		turns: [[]],
	};
	const moved = await move({ chatId: CODEX_CHAT, prompt: "Finish the tests" });
	expect(moved).toMatchObject({
		state: "moved",
		agent: "Claude",
		workspaceId: WORKSPACE,
		shownInApp: true,
		messagesLeftOut: 0,
	});
	expect(computer.tabs).toMatchObject([{ type: "newTab", focus: false }]);
	expect(computer.requests()).toMatchObject([
		{
			mode: "copy",
			sourceAgent: "codex",
			sourceSessionId: CODEX_CHAT,
			targetAgent: "claude_code",
			cwd: computer.repo,
		},
	]);
	expect(claudeLaunches()).toMatchObject([
		{
			agentConfigId: "claude-config",
			resume: { harnessSessionId: CLAUDE_COPY },
		},
	]);
	await waitFor(() => computer.messages("claude-acp").length > 0);
	expect(computer.messages("claude-acp")).toEqual(["Finish the tests"]);
	expect(computer.settings("claude-acp")).toEqual(["model=opus"]);
});

test("an agent that lists no models gets the first message at once", async () => {
	Object.assign(forkMoveTiming, { modelMs: 60_000, readyMs: 10 });
	computer.scripts["claude-acp"] = {
		start: [{ kind: "session", session: { status: "idle" } }],
		turns: [[]],
	};
	await move({ chatId: CODEX_CHAT, prompt: "Finish the tests" });
	await waitFor(() => computer.messages("claude-acp").length > 0);
	expect(computer.settings("claude-acp")).toEqual([]);
});

test("a chat that answers moves by itself when the answer ends", async () => {
	const { asked, finish, status } = await askToMove();
	expect(asked).toEqual({ state: "scheduled", agent: "Claude" });
	await Bun.sleep(30);
	expect(computer.requests()).toEqual([]);
	finish();
	await waitFor(() => claudeLaunches().length > 0);
	expect(status()).toBe("idle");
	expect(computer.requests()).toMatchObject([{ sourceSessionId: CODEX_CHAT }]);
	await waitFor(() => computer.tabs.length > 0);
	expect(computer.tabs).toMatchObject([{ type: "newTab", focus: true }]);
});

test("a chat that could not move after its answer is told why", async () => {
	await computer.close();
	computer = chatTransferFixture({ refuses: "source_too_large" });
	const { finish } = await askToMove();
	finish();
	await waitFor(() => computer.messages("codex-acp").length > 1);
	expect(computer.messages("codex-acp")[1]).toContain(
		"could not move this chat to Claude: the chat is too long",
	);
	expect(claudeLaunches()).toEqual([]);
});

test("the messages go as text only when that is asked", async () => {
	await computer.close();
	computer = chatTransferFixture({ refuses: "source_too_large" });
	expect(await move({ chatId: CODEX_CHAT })).toEqual({
		state: "refused",
		agent: "Claude",
		reason: "the chat is too long",
	});
	expect(claudeLaunches()).toEqual([]);
	const moved = await move({
		chatId: CODEX_CHAT,
		asText: true,
		prompt: "Finish the tests",
	});
	expect(moved).toMatchObject({ state: "moved" });
	expect(claudeLaunches()[0]?.resume).toBeUndefined();
	await waitFor(() => computer.messages("claude-acp").length > 0);
	const [message] = computer.messages("claude-acp");
	expect(message).toContain("Fix the cart");
	expect(message).toEndWith("Finish the tests");
});

test("a move that cannot work starts nothing and says why", async () => {
	await expect(move()).rejects.toThrow("No agent chat runs here");
	await expect(move({ chatId: "other" })).rejects.toThrow(
		"no chat with this ID",
	);
	await expect(move({ chatId: CODEX_CHAT, agent: "codex" })).rejects.toThrow(
		"already with Codex",
	);
	await expect(move({ chatId: CODEX_CHAT, agent: "gemini" })).rejects.toThrow(
		"Gemini cannot chat on this computer",
	);
	expect(computer.launches).toEqual([]);
});
