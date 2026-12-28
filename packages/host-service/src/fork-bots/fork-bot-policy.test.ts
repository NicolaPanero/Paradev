import { afterEach, expect, test } from "bun:test";
import { waitFor } from "@superset/chat-runtime/testing";
import { forkBotFixture } from "../../test/helpers/fork-bot-fixture";
import {
	forkDecide,
	forkPending,
	forkPropose,
	forkReplyForUser,
	forkResumeBotChats,
	forkStopBot,
} from "./fork-bot-policy";
import { forkBotWake, forkWithoutOutsideText } from "./fork-bot-prompts";
import { forkCountModelRequests } from "./fork-bot-sandbox";
import { forkSaveBot } from "./fork-bot-store";

const open: ReturnType<typeof forkBotFixture>[] = [];
function fixture(...args: Parameters<typeof forkBotFixture>) {
	const f = forkBotFixture(...args);
	open.push(f);
	return f;
}
afterEach(async () => {
	for (const f of open.splice(0)) await f.dispose();
});
const task = {
	projectId: "p",
	title: "Fix the date",
	prompt: "Use local time",
};

test("pause during a Jira lookup keeps the event queued", async () => {
	const f = fixture();
	f.world.onDetails = () => forkSaveBot(f.ctx, "bot", { paused: true });
	f.queue("APP-7", { source: "jira" });
	await f.look();
	expect(f.world.launched).toHaveLength(0);
	expect(f.events()[0]?.state).toBe("queued");
});

test("removing a project prevents follow-up on completed work", async () => {
	const f = fixture();
	const work = await f.bots.delegate("bot", task);
	const worker = f.agent();
	await f.prompted(1);
	await f.end("Done");
	forkSaveBot(f.ctx, "bot", { projectIds: [] });
	await expect(f.bots.followUp("bot", work.id, "Again")).rejects.toThrow(
		"permissions",
	);
	expect(worker.prompted).toHaveLength(1);
});

test("an event title and URL are excluded from the trusted text", () => {
	const f = fixture();
	f.queue("Rule", { source: "jira" });
	const text = forkBotWake(
		f.events().map((event) => ({
			...event,
			title: "Outside title",
			url: "https://outside.example",
			data: "Outside text",
		})),
		"1234",
	);
	const safe = forkWithoutOutsideText(text);
	expect(safe).toContain("Rule");
	expect(safe).not.toContain("Outside");
	expect(safe).not.toContain("outside.example");
});

test("a developer needs a one-time decision on the stored request", async () => {
	const f = fixture({ profile: "developer" });
	await expect(f.bots.delegate("bot", task)).rejects.toThrow("Approval");
	forkPropose(f.ctx, f.bot(), task, f.world.now);
	const id = forkPending(f.ctx, f.bot())[0]?.id ?? "";
	const decision = forkDecide(f.ctx, f.bot(), id, true);
	expect(decision).toMatchObject(task);
	expect(() => forkDecide(f.ctx, f.bot(), id, true)).toThrow();
});

test("a stop closes running work, invalidates decisions and prevents new turns", async () => {
	const f = fixture();
	await f.bots.delegate("bot", task);
	await f.prompted(1);
	forkPropose(f.ctx, f.bot(), task, f.world.now);
	await forkStopBot(f.ctx, f.bot());
	f.queue("Again", { manual: true });
	await f.look();
	expect(f.work()[0]?.state).toBe("closed");
	expect(f.chat.live.unfinished()).toHaveLength(0);
	expect(forkPending(f.ctx, f.bot())).toHaveLength(0);
	expect(f.world.launched).toHaveLength(1);
});

test("read-only projects cannot receive work", async () => {
	const f = fixture({ readOnlyProjects: ["p"] });
	await expect(f.bots.delegate("bot", task)).rejects.toThrow("cannot work");
});

test("the daily budget counts closed workspaces", async () => {
	const f = fixture({ maxDelegations: 1 });
	await f.bots.delegate("bot", task);
	await f.prompted(1);
	await f.end("Done");
	await expect(f.bots.delegate("bot", task)).rejects.toThrow("Daily");
});

test("workers share the bot request budget and old grants cannot spend it", () => {
	const f = fixture({ maxRequests: 1 });
	const count = (generation: number, now: number, change = 1) =>
		forkCountModelRequests(f.db, "bot", generation, now, change);
	expect(count(0, f.world.now)).toBe(true);
	expect(count(0, f.world.now)).toBe(false);
	count(0, f.world.now, -1);
	expect(count(0, f.world.now, 2)).toBe(false);
	expect(count(0, f.world.now)).toBe(true);
	const tomorrow = f.world.now + 86400000;
	forkSaveBot(f.ctx, "bot", { generation: 1 });
	expect(count(0, tomorrow)).toBe(false);
	expect(count(1, tomorrow)).toBe(true);
});

test("a developer proposal reaches the user before a workspace is created", async () => {
	const projectId = crypto.randomUUID();
	const f = fixture({ profile: "developer", projectIds: [projectId] });
	f.queue("Find the bug", { manual: true });
	await f.look();
	await f.prompted(1);
	const delegate = { ...task, projectId };
	await f.end(`I found it.\n\n${JSON.stringify({ delegate })}`);
	expect(f.work()).toHaveLength(0);
	expect(forkPending(f.ctx, f.bot())).toMatchObject([delegate]);
	expect(f.bot().lastReply).toBe("I found it.");
	await forkStopBot(f.ctx, f.bot());
	expect(forkPending(f.ctx, f.bot())).toHaveLength(0);
});

test("a bot and its worker go on together after a limit", async () => {
	const f = fixture();
	f.queue("Hello", { manual: true });
	await f.look();
	await f.prompted(1);
	const bot = f.agent();
	await f.bots.delegate("bot", task);
	await f.prompted(1);
	const worker = f.agent();
	const usageLimit = { hitAtMs: f.world.now };
	for (const agent of [bot, worker]) {
		agent.session({ usageLimit });
		agent.end(null, "failed");
	}
	await waitFor(() =>
		[bot, worker].every(
			({ sessionId }) => f.chat.live.get(sessionId)?.turn?.status === "failed",
		),
	);
	forkResumeBotChats(f.ctx, f.bot());
	await f.prompted(2, bot);
	await f.prompted(2, worker);
});

test("a request made during a pause waits for the user", async () => {
	const projectId = crypto.randomUUID();
	const f = fixture({
		profile: "developer",
		projectIds: [projectId],
		paused: true,
	});
	f.queue("Find the bug", { manual: true });
	await f.look();
	await f.prompted(1);
	await f.end(JSON.stringify({ delegate: { ...task, projectId } }));
	expect(forkPending(f.ctx, f.bot())).toHaveLength(1);
});

test("a request for a project without permission leaves a visible error", async () => {
	const f = fixture({ profile: "developer" });
	f.queue("Find the bug", { manual: true });
	await f.look();
	await f.prompted(1);
	const projectId = crypto.randomUUID();
	await f.end(JSON.stringify({ delegate: { ...task, projectId } }));
	expect(forkPending(f.ctx, f.bot())).toHaveLength(0);
	expect(f.events()[0]?.state).toBe("failed");
	expect(f.events()[0]?.error).toContain("cannot work in this project");
});

test("a reply with only a request for a workspace shows its title", () => {
	const delegate = { ...task, projectId: crypto.randomUUID() };
	expect(forkReplyForUser(JSON.stringify({ delegate }))).toBe("Fix the date");
	expect(forkReplyForUser('See {"a":1}')).toBe('See {"a":1}');
});

test("removing a project stops the bot and the worker at the next check", async () => {
	const f = fixture();
	await f.bots.delegate("bot", task);
	await f.prompted(1);
	f.world.projects.delete("p");
	await f.look();
	expect(f.bot().stopped).toBe(true);
	expect(f.chat.live.unfinished()).toHaveLength(0);
});

test("a stop during launch closes the late worker without marking it failed", async () => {
	const f = fixture();
	f.world.onLaunch = () => {
		void forkStopBot(f.ctx, f.bot());
	};
	await expect(f.bots.delegate("bot", task)).rejects.toThrow("permissions");
	expect(f.work()[0]?.state).toBe("closed");
	expect(f.chat.live.unfinished()).toHaveLength(0);
});
