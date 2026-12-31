import { describe, expect, test } from "bun:test";
import type { DurableEvent, Item } from "@superset/chat/protocol";
import {
	agentMessage,
	sessionState,
	toolCall,
	turn,
	userMessage,
} from "../../testing/fixtures";
import { createTestRuntime } from "../../testing/testRuntime";
import { ForkChatReader } from "./fork-chat-reader";

const SESSION = "session-1";

const item = (item: Item): DurableEvent => ({
	type: "item",
	turnId: "turn-1",
	item,
});
const call = (id: string, output: string, overrides = {}): DurableEvent =>
	item(
		toolCall(id, {
			title: `Run ${id}`,
			rawInput: { command: id },
			rawOutput: output,
			content: [{ type: "text", text: output }],
			...overrides,
		}),
	);

const START: DurableEvent[] = [
	{ type: "turn", turn: turn("turn-1") },
	item(userMessage("ask", "Go")),
	call("build", "one", { status: "running" }),
	call("agent", "", { status: "running", subagent: true }),
	call("inner", "nested", { parentItemId: "agent" }),
	call("build", "one two", { status: "completed" }),
	item(agentMessage("answer", "Done")),
];
const LATER: DurableEvent[] = [
	call("inner-later", "nested", { parentItemId: "agent" }),
	call("agent", "finished", { status: "completed", subagent: true }),
	call("test", "x".repeat(500), { title: "t".repeat(300) }),
	item(agentMessage("answer", "Done, and tested")),
	{ type: "turn", turn: turn("turn-1", { status: "completed" }) },
];
const IDS = [
	"build",
	"agent",
	"inner",
	"inner-later",
	"test",
	"answer",
	"missing",
];

function chat(harness = "fake", options = {}) {
	const runtime = createTestRuntime({ forkKeepLatestSessionEvent: true });
	runtime.journal.open({ sessionId: SESSION, scopeId: "workspace-1", harness });
	const pauses = { count: 0 };
	const reader = new ForkChatReader(runtime.db, {
		pageRows: 2,
		pause: async () => {
			pauses.count++;
		},
		...options,
	});
	const append = (events: DurableEvent[]) => {
		for (const event of events)
			runtime.subscriptions.publish(
				runtime.journal.appendEnvelope(SESSION, event),
			);
	};
	const expectWholeRead = async () => {
		for (const nested of [{}, { nestedSubagents: true }]) {
			const input = { sessionId: SESSION, ...nested };
			expect(await reader.outline(input)).toEqual(
				runtime.commands.getOutline(input),
			);
			expect(await reader.bodies({ ...input, itemIds: IDS })).toEqual(
				runtime.commands.getItemBodies({ ...input, itemIds: IDS }),
			);
		}
	};
	return { runtime, reader, pauses, append, expectWholeRead };
}

describe("ForkChatReader", () => {
	test("answers like a whole read, also after the chat goes on", async () => {
		const { append, expectWholeRead } = chat();
		append(START);
		await expectWholeRead();
		append(LATER);
		await expectWholeRead();
	});

	test("lets the service work between the pages, then reads only what is new", async () => {
		const { reader, append, pauses } = chat();
		append(START);
		const look = () => reader.outline({ sessionId: SESSION });
		await Promise.all([look(), look()]);
		expect(pauses.count).toBe(3);
		pauses.count = 0;
		append(LATER.slice(0, 1));
		await reader.bodies({ sessionId: SESSION, itemIds: ["build"] });
		expect(pauses.count).toBe(0);
	});

	test("recovers the MCP name of an old Codex call before the session event", async () => {
		const { append, expectWholeRead, reader } = chat("codex-acp");
		append([
			call("build", "found", {
				title: "mcp.docs.search",
				toolName: "execute",
				toolKind: "execute",
				rawInput: { server: "docs", tool: "search", arguments: {} },
			}),
			item(agentMessage("answer", "Found")),
			item(agentMessage("more", "And more")),
			{ type: "session", session: sessionState({ harness: "codex-acp" }) },
		]);
		await expectWholeRead();
		const outline = await reader.outline({ sessionId: SESSION });
		expect(outline.ok && outline.outline.items[0]?.item).toMatchObject({
			toolName: "docs/search",
			bodyOmitted: true,
		});
	});

	test("starts again when the chat is replaced, and reports a missing chat", async () => {
		const { runtime, reader, append, expectWholeRead } = chat();
		append(START);
		await reader.outline({ sessionId: SESSION });
		runtime.journal.importSession({
			replace: true,
			session: {
				sessionId: SESSION,
				scopeId: "workspace-1",
				harness: "fake",
				lastSeq: 50,
			},
			events: [{ seq: 1, event: item(agentMessage("other", "Other chat")) }],
		});
		await expectWholeRead();
		expect(await reader.outline({ sessionId: "gone" })).toEqual({
			ok: false,
			reset: "session_not_found",
		});
	});

	test("keeps the chat in use even when it is over the limit", async () => {
		const { reader, append, pauses } = chat("fake", { maxItems: 1 });
		append(START);
		await reader.outline({ sessionId: SESSION });
		pauses.count = 0;
		await reader.outline({ sessionId: SESSION });
		expect(pauses.count).toBe(0);
	});
});
