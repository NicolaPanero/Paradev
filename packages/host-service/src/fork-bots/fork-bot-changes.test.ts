import { afterEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { forkBotFixture } from "../../test/helpers/fork-bot-fixture";
import {
	forkBotEvents,
	forkBots,
	forkJiraAutomations,
} from "../db/fork-schema";
import { FORK_BOT_HANDOVER } from "./fork-bot-prompts";
import { forkSaveBot } from "./fork-bot-store";

const open: ReturnType<typeof forkBotFixture>[] = [];
function fixture(...args: Parameters<typeof forkBotFixture>) {
	const created = forkBotFixture(...args);
	open.push(created);
	return created;
}
afterEach(async () => {
	for (const { dispose } of open.splice(0)) await dispose();
});

const failed = (kind: "network") => ({
	status: "failed" as const,
	error: { message: kind, kind },
});
const FULL = { contextUsage: { used: 130_000, size: 1_000_000 } };
const running = (kind: "subagent" | "process") => ({
	backgroundTasks: [
		{ id: "task", kind, name: "Tests", canStop: true, startedAtMs: 1 },
	],
});

test("a bot deleted while its events are read starts nothing", async () => {
	const { db, look, queue, world } = fixture();
	world.onDetails = () => db.delete(forkBots).run();
	queue("APP-1", { source: "jira" });
	await look();
	expect(world.launched).toEqual([]);
});

test("a bot deleted while its chat starts leaves no chat behind", async () => {
	const { chat, db, look, queue, world } = fixture();
	world.onLaunch = () => db.delete(forkBots).run();
	queue("APP-1", { source: "jira" });
	await look();
	expect(world.launched).toHaveLength(1);
	expect(world.left).toEqual(["home"]);
	expect(chat.live.unfinished()).toEqual([]);
});

test("an event that the user cancels while the others are read stays away", async () => {
	const { db, events, look, prompted, queue, world } = fixture();
	const cancelled = queue("APP-1", { source: "jira" });
	queue("APP-2", { source: "jira" });
	world.onDetails = () =>
		db
			.update(forkBotEvents)
			.set({ state: "cancelled" })
			.where(eq(forkBotEvents.id, cancelled))
			.run();
	await look();
	expect(await prompted(1)).not.toContain("APP-1");
	expect(events().map((event) => event.state)).toEqual([
		"cancelled",
		"delivered",
	]);
});

test("a bot that lost its folder goes on in a new one, with the end of the old chat", async () => {
	const { agent, bot, end, events, look, prompted, queue, workspace, world } =
		fixture();
	queue("Hello");
	await look();
	await prompted(1);
	await end("Marta decides.");
	workspace("new-home", { projectId: null });
	world.home = "new-home";
	queue("Any news?");
	await look();
	expect(world.launched[1]?.workspaceId).toBe("new-home");
	expect(await prompted(1, agent())).toContain("You: Marta decides.");
	expect(events()[1]).toMatchObject({ state: "delivered", error: null });
	expect(bot().failures).toBe(0);
});

test("settings changed while a chat starts count for the chat after it", async () => {
	const { bot, ctx, look, queue, world } = fixture();
	world.onLaunch = () => forkSaveBot(ctx, "bot", { role: "Watch the errors" });
	queue("Hello");
	await look();
	expect(bot().freshChat).toBe(true);
});

test("another chat in the folder does not end the turn of the bot", async () => {
	const { agent, bot, end, events, look, openOther, prompted, queue, write } =
		fixture();
	queue("Read APP-1");
	await look();
	await prompted(1);
	const asked = agent();
	const other = await openOther();
	write("What is this folder?", other);
	await prompted(1, other);
	await end("A bot lives here.", { agent: other });
	expect(events()[0]?.state).toBe("delivered");
	await end("APP-1 fails.", { agent: asked });
	expect(events()[0]?.state).toBe("done");
	expect(bot().lastReply).toBe("APP-1 fails.");
});

test("events are done when their turn ends, also when the user wrote more", async () => {
	const { bot, end, events, look, prompted, queue, write } = fixture();
	queue("Read APP-1");
	await look();
	await prompted(1);
	write("And APP-2");
	await end("APP-1 fails.");
	expect(await prompted(2)).toBe("And APP-2");
	expect(events()[0]?.state).toBe("done");
	expect(bot().lastReply).toBe("APP-1 fails.");
	await end(null, failed("network"));
	expect(events()[0]?.state).toBe("done");
});

test("a message of the user does not take the place of the note", async () => {
	const { agent, bot, end, look, prompted, queue, say, write } = fixture();
	queue("Read all the tickets");
	await look();
	await prompted(1);
	await say(FULL);
	await end("I read them.");
	expect(await prompted(2)).toBe(FORK_BOT_HANDOVER);
	write("Thanks!");
	await end("APP-7 waits for Marta.");
	await prompted(3);
	await end("You are welcome.");
	expect(bot()).toMatchObject({
		handover: "APP-7 waits for Marta.",
		lastReply: "You are welcome.",
	});
	queue("Any news?");
	await look();
	expect(await prompted(4)).toBe(FORK_BOT_HANDOVER);
	await end("APP-7 waits for Marta. The user said thanks.");
	expect(await prompted(1, agent())).toContain("The user said thanks.");
});

test("a note that the user stops gives way to the end of the chat", async () => {
	const { bot, end, look, prompted, queue, say, write } = fixture();
	queue("Read all the tickets");
	await look();
	await prompted(1);
	await say(FULL);
	await end("I read them.");
	await prompted(2);
	await end(null, { status: "interrupted" });
	write("Wait a moment");
	await prompted(3);
	await end("I wait.");
	expect(bot().handover).toContain("You: I read them.");
});

test("a full chat stays while an agent that the bot started works in it", async () => {
	const { agent, end, look, prompted, queue, say, world } = fixture();
	queue("Read all the tickets");
	await look();
	await prompted(1);
	await say({ ...FULL, ...running("subagent") });
	await end("An agent reads them.");
	queue("Any news?");
	await look(60);
	expect(await prompted(2)).toBe("Any news?");
	await say({ backgroundTasks: [] });
	await end("They are read.");
	expect(await prompted(3)).toBe(FORK_BOT_HANDOVER);
	expect(world.launched).toHaveLength(1);
	expect(agent().prompted).toHaveLength(3);
});

test("a new chat of the user does not take over the size of the old one", async () => {
	const { bot, end, look, openOther, prompted, queue, say, world, write } =
		fixture();
	queue("Hello");
	await look();
	await prompted(1);
	await end("Hello.");
	write("Read all the tickets");
	await prompted(2);
	await say(FULL);
	await end("I read them.");
	expect(bot().contextUsed).toBe(130_000);
	const other = await openOther();
	queue("Any news?");
	await look();
	expect(await prompted(1, other)).toBe("Any news?");
	expect(world.launched).toHaveLength(1);
	await end("No.");
	expect(bot().contextUsed).toBeNull();
});

test("only the event that failed too often gives up", async () => {
	const { agent, db, events, look, prompted, queue, restart } = fixture();
	const old = queue("APP-1");
	queue("APP-2");
	db.update(forkBotEvents)
		.set({ tries: 2 })
		.where(eq(forkBotEvents.id, old))
		.run();
	await look();
	await prompted(1);
	await restart();
	await look(3);
	expect(events()).toMatchObject([
		{ state: "failed" },
		{ state: "delivered", tries: 1 },
	]);
	const text = await prompted(1, agent());
	expect(text).toContain("APP-2");
	expect(text).not.toContain("APP-1");
});

test("the daily limit counts also what the list of events forgot", async () => {
	const { db, end, events, look, prompted, queue } = fixture({ maxWakes: 1 });
	queue("APP-1", { source: "jira" });
	await look();
	await prompted(1);
	await end("Read it");
	db.delete(forkBotEvents).run();
	queue("APP-2", { source: "jira" });
	await look();
	expect(events()[0]?.state).toBe("queued");
	await look(24 * 60);
	expect(events()[0]?.state).toBe("delivered");
});

test("events of an automation that the user stopped wait for it", async () => {
	const { db, events, look, queue } = fixture();
	const enable = (enabled: boolean) =>
		db.update(forkJiraAutomations).set({ enabled }).run();
	enable(false);
	queue("APP-1", { source: "jira", ruleId: "rule" });
	await look();
	expect(events()[0]?.state).toBe("queued");
	enable(true);
	await look();
	expect(events()[0]?.state).toBe("delivered");
});

test("the user opens a bot whose next chat has to be a new one", async () => {
	const { agent, bots, chat, ctx, bot, end, look, prompted, queue } = fixture();
	queue("Hello");
	await look();
	await prompted(1);
	await end("Marta decides.");
	const old = agent();
	forkSaveBot(ctx, "bot", { freshChat: true });
	expect(await bots.open("bot")).toMatchObject({ terminalId: "terminal-2" });
	const text = await prompted(1, agent());
	expect(text).toContain("You: Marta decides.");
	expect(text).toEndWith("then answer only `Nothing to report.`");
	expect(chat.sessions.get(old.sessionId)?.closedAt).toBeTruthy();
	expect(bot()).toMatchObject({ freshChat: false, handover: null });

	// While the bot works, its chat stays.
	forkSaveBot(ctx, "bot", { freshChat: true });
	expect(await bots.open("bot")).toMatchObject({ terminalId: "terminal-2" });
});

test("a bot follows the chat that an update of the app started again", async () => {
	const { agent, chat, end, events, look, prompted, queue, restart } =
		fixture();
	queue("Close the ticket");
	await look();
	await prompted(1);
	const { sessionId } = agent();
	await restart();
	chat.commands.resumeSession({
		scopeId: "home",
		harness: "claude-acp",
		harnessSessionId: `native-${sessionId}`,
		sourceSessionId: sessionId,
		terminalId: "terminal-1",
		cwd: "/tmp",
		prompts: [[{ type: "text", text: "Go on" }]],
		pausedPrompts: [],
	});
	expect(await prompted(1, agent())).toBe("Go on");
	await look(5);
	expect(events()[0]).toMatchObject({ state: "delivered", tries: 0 });
	await end("Closed.");
	expect(events()[0]?.state).toBe("done");
});
