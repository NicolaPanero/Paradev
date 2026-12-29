import { expect, test } from "bun:test";
import type { ChatTransport } from "@superset/chat/client";
import { startChatBeside } from "./startChatBeside";

function transportWith(statuses: string[]) {
	const closed: string[] = [];
	const transport = {
		createSession: async () => ({ sessionId: "new" }),
		getSession: async () => ({
			live: true,
			session: { status: statuses.shift() ?? "starting" },
		}),
		closeSession: async ({ sessionId }: { sessionId: string }) => {
			closed.push(sessionId);
		},
	} as unknown as ChatTransport;
	return { transport, closed };
}

const input = {
	commandId: "00000000-0000-4000-8000-000000000000",
	workspaceId: "workspace",
	harness: "codex",
};

test("returns only when the new chat runs", async () => {
	const statuses = ["starting", "starting", "idle"];
	const { transport, closed } = transportWith(statuses);
	expect(await startChatBeside(transport, input, { pollMs: 1 })).toBe("new");
	expect(statuses).toEqual([]);
	expect(closed).toEqual([]);
});

test("closes a chat that did not start", async () => {
	const { transport, closed } = transportWith(["starting", "dead"]);
	await expect(
		startChatBeside(transport, input, { pollMs: 1 }),
	).rejects.toThrow("chat_start_failed");
	expect(closed).toEqual(["new"]);
});
