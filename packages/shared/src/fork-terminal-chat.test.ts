import { expect, test } from "bun:test";
import { canResumeTerminalChat, forkChatSource } from "./fork-terminal-chat";

const source = { agentId: "codex", agentSessionId: "original", startedAt: 123 };
const idle = { ...source, lastEventType: "Stop" };

test("a terminal resumed from chat can return before the next prompt", () => {
	expect(
		canResumeTerminalChat({ ...idle, lastEventType: "Attached" }, source),
	).toBe(true);
	expect(
		forkChatSource({ ...idle, agentSessionId: undefined }),
	).toBeUndefined();
});

test("a new turn or pending work prevents disposal during chat preparation", () => {
	for (const change of [
		{ lastEventType: "Start" },
		{ lastEventType: "PermissionRequest" },
		{ queuedPrompts: 1 },
		{ subagents: [{}] },
		{ backgroundTasks: [{}] },
	]) {
		expect(canResumeTerminalChat({ ...idle, ...change }, source)).toBe(false);
	}
});

test("a closed or replaced session cannot authorize switching the current terminal", () => {
	expect(canResumeTerminalChat(idle, source)).toBe(true);
	expect(canResumeTerminalChat(undefined, source)).toBe(false);
	for (const change of [
		{ agentId: "claude" },
		{ agentSessionId: "other" },
		{ startedAt: 456 },
		{ endedAt: 234 },
		{ chatSessionId: "chat" },
	]) {
		expect(canResumeTerminalChat({ ...idle, ...change }, source)).toBe(false);
	}
});
