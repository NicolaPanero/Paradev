import { afterEach, expect, test } from "bun:test";
import type { Envelope } from "@superset/chat/protocol";
import type { LiveSession } from "@superset/chat-runtime";
import { forkBotFixture } from "../../test/helpers/fork-bot-fixture";
import { createChatAgentBridge } from "../chat-v3/chatAgentBridge";
import { forkBotQuestions } from "../db/fork-schema";
import { TerminalAgentStore } from "../terminal-agents";
import type { HostServiceContext } from "../types";
import {
	forkEndsQuietly,
	forkSaysNothing,
	forkSetQuietTurns,
} from "./fork-bot-quiet";
import { forkSaveBot } from "./fork-bot-store";

const open: ReturnType<typeof forkBotFixture>[] = [];
afterEach(async () => {
	forkSetQuietTurns(null);
	for (const { dispose } of open.splice(0)) await dispose();
});

test("only the last line can say that there is nothing to report", () => {
	expect(forkSaysNothing("I read APP-1.\n\n**Nothing to report.**")).toBe(true);
	expect(forkSaysNothing("Nothing to report on APP-1, but APP-2 fails.")).toBe(
		false,
	);
	expect(forkSaysNothing(null)).toBe(false);
});

test("a bot is quiet when it says so or asks, and its agents report to it", async () => {
	const fixture = forkBotFixture();
	open.push(fixture);
	const { bot, bots, ctx, db, end, look, prompted, queue, world } = fixture;
	const home = { workspaceId: "home", terminalId: "terminal-1" };
	queue("APP-1", { source: "jira" });
	await look();
	await prompted(1);
	expect(forkEndsQuietly(ctx, { ...home, lastReply: "It fails." })).toBe(false);
	await end("It fails.");
	queue("APP-2", { source: "jira" });
	await look();
	await prompted(2);
	await end("Nothing to report.");
	expect(bot().lastReply).toBe("It fails.");

	db.insert(forkBotQuestions)
		.values({
			id: "question",
			botId: "bot",
			question: "Close it?",
			options: [],
			state: "open",
			createdAt: world.now + 1,
			updatedAt: world.now + 1,
		})
		.run();
	expect(forkEndsQuietly(ctx, { ...home, lastReply: "I asked you." })).toBe(
		true,
	);

	const work = await bots.delegate("bot", {
		projectId: "p",
		title: "Fix it",
		prompt: "Fix it",
	});
	const place = {
		workspaceId: work.workspaceId ?? "",
		terminalId: work.terminalId ?? "",
	};
	expect(forkEndsQuietly(ctx, place)).toBe(true);
	expect(forkEndsQuietly(ctx, { ...place, terminalId: "of-the-user" })).toBe(
		false,
	);
	// A paused bot does not hear about its work, so the user does.
	forkSaveBot(ctx, "bot", { paused: true });
	expect(forkEndsQuietly(ctx, place)).toBe(false);
});

test("a message of the user always gets its answer", async () => {
	const fixture = forkBotFixture();
	open.push(fixture);
	const { bot, ctx, end, look, prompted, queue } = fixture;
	const lastReply = "I cannot search the web.\n\nNothing to report.";
	queue("Search the web", { source: "message" });
	await look();
	await prompted(1);
	expect(
		forkEndsQuietly(ctx, {
			workspaceId: "home",
			terminalId: "terminal-1",
			lastReply,
		}),
	).toBe(false);
	await end(lastReply);
	expect(bot().lastReply).toBe("I cannot search the web.");
});

test("the quiet end of a turn frees the chat and notifies nobody", () => {
	const events: string[] = [];
	const terminalAgentStore = new TerminalAgentStore();
	const bridge = createChatAgentBridge({
		db: {
			query: {
				workspaces: { findFirst: () => ({ sync: () => undefined }) },
			},
		},
		eventBus: {
			broadcastAgentLifecycle: (event: { eventType: string }) =>
				events.push(event.eventType),
			broadcastAgentBindingsChanged() {},
		},
		terminalAgentStore,
	} as unknown as HostServiceContext);
	let seq = 0;
	const status = (value: string) =>
		bridge.published(
			{
				v: 1,
				sessionId: "chat",
				ts: 0,
				cursor: { epoch: "e", seq: seq++ },
				event: { type: "session", session: { status: value } },
			} as Envelope,
			{ queuedCount: 0 } as LiveSession,
		);
	bridge.started({
		sessionId: "chat",
		scopeId: "home",
		harness: "claude-acp",
		cwd: "/tmp",
		terminalId: "terminal",
	});
	status("idle");
	status("running");
	forkSetQuietTurns(({ workspaceId }) => workspaceId === "home");
	status("idle");
	expect(events).toEqual(["Start"]);
	expect(terminalAgentStore.getChat("terminal")?.lastEventType).toBe("Stop");
	forkSetQuietTurns(() => {
		throw new Error("closed");
	});
	status("running");
	status("idle");
	expect(events).toEqual(["Start", "Start", "Stop"]);
	bridge.stopped("chat");
});
