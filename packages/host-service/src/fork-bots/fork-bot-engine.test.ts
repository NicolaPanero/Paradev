import { afterEach, expect, test } from "bun:test";
import { waitFor } from "@superset/chat-runtime/testing";
import { forkBotFixture } from "../../test/helpers/fork-bot-fixture";
import { forkReadBotChat } from "./fork-bot-chat";
import { FORK_BOT_HANDOVER } from "./fork-bot-prompts";
import { forkSaveBot } from "./fork-bot-store";
import { FORK_BLOCKED_TURN } from "./fork-bot-turn";

const open: ReturnType<typeof forkBotFixture>[] = [];
function fixture(...args: Parameters<typeof forkBotFixture>) {
	const created = forkBotFixture(...args);
	open.push(created);
	return created;
}
afterEach(async () => {
	for (const { dispose } of open.splice(0)) await dispose();
});

const failed = (kind: "network" | "refused" | "auth", message = kind) => ({
	status: "failed" as const,
	error: { message, kind },
});

test("the first message starts a chat that knows the bot, the next goes on in it", async () => {
	const { bot, end, events, look, prompted, queue, world } = fixture();
	queue("What is open?");
	await look();
	const first = await prompted(1);
	expect(first).toContain("You are Ada. Read `AGENTS.md`");
	expect(first).toEndWith("What is open?");
	await end("Nothing is open.");
	expect(events()).toMatchObject([{ state: "done" }]);
	expect(bot()).toMatchObject({ lastReply: "Nothing is open.", failures: 0 });

	queue("And tomorrow?");
	await look();
	expect(await prompted(2)).toBe("And tomorrow?");
	expect(world.launched).toHaveLength(1);
});

test("events that come while the bot works wait, then arrive together", async () => {
	const { end, events, look, prompted, queue, world } = fixture();
	queue("Start");
	await look();
	world.details = "The date is null.";
	queue("APP-1 Empty page", { source: "jira" });
	queue("APP-2 Slow page", { source: "jira" });
	await look();
	expect(events().map((event) => event.state)).toEqual([
		"delivered",
		"queued",
		"queued",
	]);
	await end("Done");
	const text = await prompted(2);
	expect(text).toContain("## 1. Jira issue: APP-1 Empty page");
	expect(text).toContain("## 2. Jira issue: APP-2 Slow page");
	expect(text).toContain("The date is null.");
});

test("the daily limit and a pause hold events back, but not the user", async () => {
	const { ctx, end, events, look, prompted, queue } = fixture({ maxWakes: 1 });
	queue("APP-1", { source: "jira" });
	await look();
	await prompted(1);
	await end("Read it");
	queue("APP-2", { source: "jira" });
	await look();
	expect(events()[1]?.state).toBe("queued");
	forkSaveBot(ctx, "bot", { paused: true });
	queue("Stop that", { manual: true });
	await look();
	expect(await prompted(2)).toBe("Stop that");
	expect(events()[1]?.state).toBe("queued");
});

test("a turn cut off by a restart goes to the bot again, but not for ever", async () => {
	const { agent, events, look, prompted, queue, restart } = fixture();
	queue("Close the ticket");
	await look();
	await prompted(1);
	for (const tries of [1, 2]) {
		await restart();
		await look();
		expect(events()[0]?.state).toBe("delivered");
		await look(3);
		expect(await prompted(1, agent())).toContain("your turn was cut off");
		expect(events()[0]).toMatchObject({ state: "delivered", tries });
	}
	await restart();
	await look(3);
	expect(events()[0]?.state).toBe("failed");
});

test("a failure that passes is tried again later, a refusal is not", async () => {
	const { end, events, look, prompted, queue } = fixture();
	queue("Read the logs");
	await look();
	await prompted(1);
	await end(null, failed("network", "ECONNRESET" as never));
	expect(events()[0]).toMatchObject({ state: "queued", tries: 1 });
	await look(1.1);
	await prompted(2);
	await end(null, failed("refused"));
	expect(events()[0]).toMatchObject({ state: "failed", error: "refused" });
});

test("an agent that is not signed in keeps the events and pauses the bot", async () => {
	const { bot, end, events, look, prompted, queue } = fixture();
	queue("APP-1", { source: "jira" });
	await look();
	for (const count of [1, 2, 3]) {
		await prompted(count);
		const { status, error } = failed("auth", "Sign in again" as never);
		await end(null, {
			status,
			error:
				count < 3 ? error : { ...FORK_BLOCKED_TURN, ...error, kind: "unknown" },
		});
		await look(20);
	}
	expect(bot()).toMatchObject({ paused: true, pausedReason: "Sign in again" });
	expect(events()[0]).toMatchObject({ state: "queued", tries: 0 });
});

test("an agent that ends before it starts keeps the events and pauses the bot", async () => {
	const { agent, bot, chat, events, look, prompted, queue } = fixture();
	queue("APP-1", { source: "jira" });
	await look();
	const message = "Authorize this account";
	for (const failures of [1, 2, 3]) {
		const { sessionId } = agent();
		await prompted(1);
		agent().end(null, "failed", { message, kind: "unknown" });
		agent().session({ status: "dead" });
		await waitFor(
			() => (chat.live.get(sessionId)?.state.status ?? "dead") === "dead",
		);
		await look();
		expect(events()[0]).toMatchObject({ state: "queued", error: message });
		expect(bot()).toMatchObject({ failures });
		await look(20);
	}
	expect(bot()).toMatchObject({ paused: true, pausedReason: message });
});

test("an agent that did something before it broke does not do it again", async () => {
	const { agent, chat, events, look, prompted, queue } = fixture();
	queue("APP-1", { source: "jira" });
	await look();
	await prompted(1);
	const { sessionId } = agent();
	const error = { message: "Broken", kind: "unknown" as const };
	agent().end("I wrote the comment.", "failed", error);
	agent().session({ status: "dead" });
	await waitFor(
		() => (chat.live.get(sessionId)?.state.status ?? "dead") === "dead",
	);
	await look();
	expect(events()[0]).toMatchObject({ state: "failed", error: "Broken" });
});

test("a bot that cannot start says why, and keeps the events", async () => {
	const { bot, events, look, queue, world } = fixture();
	world.fail = "No space left";
	queue("Hello");
	await look();
	expect(events()[0]).toMatchObject({
		state: "queued",
		error: "No space left",
	});
	await look(2);
	await look(6);
	expect(bot()).toMatchObject({ paused: true, pausedReason: "No space left" });
});

test("a long chat goes on in a new one, with a note of the bot", async () => {
	const { agent, bot, chat, end, look, prompted, queue, say, world } =
		fixture();
	queue("Read all the tickets");
	await look();
	await prompted(1);
	await say({ contextUsage: { used: 130_000, size: 1_000_000 } });
	await end("I read them.");
	const old = agent();
	expect(await prompted(2)).toBe(FORK_BOT_HANDOVER);
	await end("APP-7 waits for Marta.");
	expect(bot()).toMatchObject({
		handover: "APP-7 waits for Marta.",
		lastReply: "I read them.",
	});

	queue("Any news?");
	await look();
	expect(world.launched).toHaveLength(2);
	const text = await prompted(1, agent());
	expect(text).toContain("<note>\nAPP-7 waits for Marta.\n</note>");
	expect(text).toEndWith("Any news?");
	expect(chat.sessions.get(old.sessionId)?.closedAt).toBeTruthy();
	expect(bot()).toMatchObject({ freshChat: false, handover: null });
});

test("what the user says in the old chat is in the note of the new one", async () => {
	const { agent, end, look, prompted, queue, say, write } = fixture();
	queue("Read all the tickets");
	await look();
	await prompted(1);
	await say({ contextUsage: { used: 130_000, size: 1_000_000 } });
	await end("I read them.");
	await prompted(2);
	await end("First note");
	write("Marta answered");
	await prompted(3);
	await end("Good.");
	queue("Any news?");
	await look();
	expect(await prompted(4)).toBe(FORK_BOT_HANDOVER);
	await end("Second note");
	expect(await prompted(1, agent())).toContain("Second note");
});

test("a bot with another agent leaves a chat that waits for its limit", async () => {
	const { agent, chat, ctx, end, events, look, prompted, queue, say, world } =
		fixture();
	queue("Hello");
	await look();
	await prompted(1);
	await end("I am here.");
	queue("Read APP-1");
	await look();
	await prompted(2);
	const limited = agent().sessionId;
	await say({
		usageLimit: { hitAtMs: world.now, resetsAtMs: Date.now() + 3_600_000 },
	});
	await look(30);
	expect(
		forkReadBotChat(ctx, { workspaceId: "home", sessionId: null }),
	).toMatchObject({
		status: "limited",
	});
	expect(chat.live.get(limited)?.state.usageLimit?.resumeAtReset).toBe(true);
	expect(events()[1]?.state).toBe("delivered");

	forkSaveBot(ctx, "bot", { freshChat: true, agent: { agent: "codex" } });
	await look();
	expect(world.launched.at(-1)?.agent).toEqual({ agent: "codex" });
	expect(await prompted(1, agent())).toContain("You: I am here.");
});

test("work goes to another agent, and the bot hears how it ends", async () => {
	const { agent, bots, end, look, prompted, queue, work, world } = fixture({
		worker: { agent: "codex" },
	});
	queue("Fix APP-1");
	await look();
	await prompted(1);
	const ada = agent();
	const request = { projectId: "p", title: "Fix the date", prompt: "Fix it" };
	const given = await bots.delegate("bot", request);
	expect(given).toMatchObject({
		state: "working",
		branch: expect.stringMatching(/^bot\/fix-the-date-/),
	});
	expect(world.launched[1]).toMatchObject({ agent: { agent: "codex" } });
	expect(await prompted(1, agent())).toStartWith("Fix it");
	await expect(bots.delegate("bot", request)).rejects.toThrow("already work");
	await expect(
		bots.delegate("bot", { ...request, projectId: "other" }),
	).rejects.toThrow("cannot work in this project");

	const worker = agent();
	await end("Codex works on it.", { agent: ada });
	await end("Fixed, with a test.", { agent: worker });
	expect(work()[0]).toMatchObject({
		state: "finished",
		summary: "Fixed, with a test.",
	});
	const news = await prompted(2, ada);
	expect(news).toContain("The agent finished.");
	expect(news).toContain("Fixed, with a test.");
	expect(news).toContain("Project: app");

	await bots.followUp("bot", given.id, "Also the time");
	expect(await prompted(2, worker)).toBe("Also the time");
	expect(work()[0]?.state).toBe("working");
});

test("the bot hears about work that the user stopped or put away", async () => {
	const { agent, archive, bots, end, events, look, work } = fixture();
	const request = { projectId: "p", title: "Fix it", prompt: "Fix it" };
	await bots.delegate("bot", request);
	await end(null, { status: "interrupted", agent: agent() });
	expect(work()[0]?.state).toBe("closed");
	expect(events()[0]?.text).toContain("The user stopped this agent.");
	const second = await bots.delegate("bot", request);
	archive(second.id);
	await look();
	expect(events()[1]?.text).toContain("closed the workspace of this work");
});

test("the user opens a chat with a bot that never worked", async () => {
	const { bots, look, prompted, queue, world } = fixture();
	expect(await bots.open("bot")).toEqual({
		workspaceId: "home",
		terminalId: "terminal-1",
	});
	expect(await bots.open("bot")).toMatchObject({ terminalId: "terminal-1" });
	queue("Hello");
	await look();
	expect(await prompted(1)).toBe("Hello");
	expect(world.launched).toHaveLength(1);
});
