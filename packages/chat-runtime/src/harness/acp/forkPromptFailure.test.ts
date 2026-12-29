import { expect, test } from "bun:test";
import type { AdapterEvent } from "../types";
import { AcpAdapter } from "./acpAdapter";
import { ForkPromptFailure } from "./forkPromptFailure";
import type { AcpTransportHandlers } from "./rpcClient";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const PING = "\n\nError: RetriableError: [unavailable] PING timed out";

test("only a terminal Cursor error frame becomes a failed prompt", () => {
	const failure = new ForkPromptFailure();
	for (const chunk of [
		`Example: ${PING}`,
		`\`\`\`${PING}\n\`\`\``,
		`${PING}\nExplanation follows.`,
		"\n\nPlease sign in to continue with the setup.",
	]) {
		failure.capture("turn", chunk);
		expect(() => failure.assertSucceeded("turn", {})).not.toThrow();
	}
	failure.capture("turn", PING);
	failure.capture("turn", "This is an example error.");
	expect(() => failure.assertSucceeded("turn", {})).not.toThrow();
	failure.capture("old", PING);
	expect(() => failure.assertSucceeded("next", {})).not.toThrow();
});

/** One prompt to an agent that says `chunks` and then ends with `result`. */
async function prompt(
	options: { forkCursorModelSelection?: boolean; forkTypedFailures?: boolean },
	chunks: string[],
	result: object,
) {
	let handlers!: AcpTransportHandlers;
	const sent: { method?: string; params?: unknown }[] = [];
	const events: AdapterEvent[] = [];
	const configOptions = [
		{
			id: "model",
			name: "Model",
			category: "model",
			type: "select",
			currentValue: "gemini-4-argon",
			options: [{ value: "gemini-4-argon", name: "Gemini 4 Argon" }],
		},
	];
	const answer = (message: object) =>
		handlers.onLine(JSON.stringify({ jsonrpc: "2.0", ...message }));
	const adapter = new AcpAdapter({
		...options,
		command: "fake-agent",
		createTransport: (_options, target) => {
			handlers = target;
			return {
				close: async () => {},
				send(line) {
					const frame = JSON.parse(line);
					sent.push(frame);
					if (frame.id === undefined) return;
					queueMicrotask(() => {
						if (frame.method !== "session/prompt")
							return answer({
								id: frame.id,
								result:
									frame.method === "initialize"
										? { protocolVersion: 1 }
										: { sessionId: "session", configOptions },
							});
						for (const text of chunks)
							answer({
								method: "session/update",
								params: {
									sessionId: "session",
									update: {
										sessionUpdate: "agent_message_chunk",
										content: { type: "text", text },
									},
								},
							});
						answer({ id: frame.id, result });
					});
				},
			};
		},
	});
	const pump = (async () => {
		for await (const event of adapter.start({ cwd: "/tmp" }))
			events.push(event);
	})();
	await tick();
	adapter.prompt([{ type: "text", text: "Write a long answer" }]);
	await tick();
	await tick();
	await adapter.dispose();
	await pump;
	const items = events.flatMap((e) => (e.kind === "item" ? [e.item] : []));
	return {
		sent,
		turn: events.flatMap((e) => (e.kind === "turn" ? [e.turn] : [])).at(-1),
		message: items.filter((item) => item.kind === "agent_message").at(-1),
		notice: items.filter((item) => item.kind === "notice").at(-1),
	};
}

test.each([
	[PING, "timeout"],
	["\n\nError: RetriableError: [resource_exhausted] Error", "network"],
	["\n\nError: RetriableError: [unknown] HTTP 500", "network"],
	["\n\nError: RetriableError: Stream ended without turnEnded", "network"],
	["\n\nError: NonRetriableError: Conversation data missing", "unknown"],
	["\n\nError: [unauthenticated] Backend rejected authentication.", "auth"],
	["\n\nPlease sign in to continue", "auth"],
	["\n\nUpgrade your plan to continue", "usage_limit"],
])("Cursor's successful ACP result cannot hide %s", async (error, kind) => {
	const prefix = "Testo già generato.\n".repeat(2000);
	const { sent, turn, message, notice } = await prompt(
		{ forkCursorModelSelection: true },
		[prefix, error],
		{ stopReason: "end_turn" },
	);
	const text = error.trimStart();
	expect(turn).toMatchObject({
		status: "failed",
		error: { message: text, kind },
	});
	expect(message).toMatchObject({ text: prefix + error });
	expect(notice).toMatchObject({ noticeKind: "error", text });
	expect(sent.filter((f) => f.method === "session/prompt")).toHaveLength(1);
});

const reported = (severity: string, title: string, actions: string[]) => ({
	stopReason: "end_turn",
	_meta: {
		jetbrains: { air: { sessionFailure: { severity, title, actions } } },
	},
});

test("Codex reports the failure of a prompt to a chat that asks for it", async () => {
	const typed = { forkTypedFailures: true };
	const busy = await prompt(typed, [], reported("error", "Busy", ["retry"]));
	expect(busy.turn).toMatchObject({
		status: "failed",
		error: { message: "Busy", kind: "network" },
	});
	expect(JSON.stringify(busy.sent[0])).toContain("sessionFailure");
	const denied = await prompt(typed, [], reported("error", "No", []));
	expect(denied.turn?.error).toMatchObject({ message: "No", kind: "unknown" });
	const warned = await prompt(typed, [], reported("warning", "Slow", []));
	expect(warned.turn?.status).toBe("completed");
	const normal = await prompt({}, [], { stopReason: "end_turn" });
	expect(JSON.stringify(normal.sent[0])).not.toContain("sessionFailure");
});
