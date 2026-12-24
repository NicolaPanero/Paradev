import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type ChatRuntime,
	FakeHarness,
	type HarnessFactoryOptions,
} from "@superset/chat-runtime";
import { createTestRuntime, waitFor } from "@superset/chat-runtime/testing";
import type { ForkBotSettings } from "@superset/shared/fork-integrations";
import { eq } from "drizzle-orm";
import { forkAutomationFixture } from "../../../../test/helpers/fork-automation-fixture";
import { forkBotEvents, forkBots } from "../../../db/fork-schema";
import { hostAgentConfigs, projects, workspaces } from "../../../db/schema";
import { startForkBots } from "../../../fork-bots/fork-bot-host";
import { forkScanAutomations } from "../../../fork-integrations/fork-automation-engine";
import {
	initTerminalBaseEnv,
	resetTerminalBaseEnvForTests,
} from "../../../terminal/env";
import { TerminalAgentStore } from "../../../terminal-agents";
import { forkTasksRouter } from "./fork-integrations";

const PROJECT = "a0000001-0000-4000-8000-000000000001";
const sharedHome = process.env.SUPERSET_HOME_DIR;
let folder = "";
const open: (() => Promise<void>)[] = [];

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "fork-bot-procedures-"));
	process.env.SUPERSET_HOME_DIR = folder;
	initTerminalBaseEnv({ PATH: "/usr/bin", ANTHROPIC_API_KEY: "test" });
});
afterEach(async () => {
	for (const close of open.splice(0).reverse()) await close();
	resetTerminalBaseEnvForTests();
	if (sharedHome === undefined) delete process.env.SUPERSET_HOME_DIR;
	else process.env.SUPERSET_HOME_DIR = sharedHome;
	rmSync(folder, { recursive: true, force: true });
});

const settings: ForkBotSettings = {
	name: "Ada",
	face: "ada",
	role: "Look after the bookings",
	agent: { agent: "claude" },
	worker: null,
	projectIds: [PROJECT],
	language: null,
	maxWakes: 40,
	maxWork: 3,
};

async function setup() {
	const agents: FakeHarness[] = [];
	const chat: ChatRuntime = createTestRuntime({
		observer: { started() {}, published() {}, stopped() {} },
		harnesses: new Map([
			[
				"claude-acp",
				({ sessionId }: HarnessFactoryOptions) => {
					const agent = new FakeHarness({
						start: [
							{
								kind: "session",
								session: { status: "idle", harnessSessionId: sessionId },
							},
						],
						turns: [
							[
								{
									kind: "turn",
									turn: {
										id: "t",
										status: "completed",
										startedAtMs: Date.now() + 1000,
										completedAtMs: Date.now() + 1000,
									},
								},
							],
						],
					});
					agents.push(agent);
					return agent;
				},
			],
		]),
	});
	const base = forkAutomationFixture({
		isAuthenticated: true,
		runtime: { chat: () => chat },
		terminalAgentStore: new TerminalAgentStore(),
		eventBus: { broadcastWorkspaceChanged() {} },
	});
	const { ctx, db, sqlite } = base;
	sqlite.exec("PRAGMA foreign_keys = ON");
	open.push(async () => {
		await chat.dispose();
		sqlite.close();
	});
	db.insert(projects).values({ id: PROJECT, repoPath: "/repo/app" }).run();
	db.insert(hostAgentConfigs)
		.values({
			id: "claude",
			presetId: "claude",
			command: "claude",
			promptTransport: "argv",
			label: "Claude",
			displayOrder: 0,
			envJson: JSON.stringify({ CLAUDE_CONFIG_DIR: folder }),
		})
		.run();
	const api = forkTasksRouter.createCaller(ctx);
	const { id } = await api.botCreate(settings);
	const home = () => {
		const bot = db.select().from(forkBots).get();
		const row = db
			.select()
			.from(workspaces)
			.where(eq(workspaces.id, bot?.workspaceId ?? ""))
			.get();
		if (!row) throw new Error("no home");
		return row;
	};
	const events = () => db.select().from(forkBotEvents).all();
	const rule = {
		projectId: PROJECT,
		name: "Triage",
		jql: "",
		agent: "claude",
		prompt: "Read it",
		options: { sourceKind: "manual" as const, botId: id },
	};
	return { ...base, agents, api, events, home, id, rule };
}

test("a new bot has a folder, and new settings go there", async () => {
	const { api, db, home, id } = await setup();
	const identity = () =>
		readFileSync(join(home().worktreePath, "AGENTS.md"), "utf8");
	expect(home()).toMatchObject({ projectId: null, name: "Ada" });
	expect(identity()).toContain("Look after the bookings");
	expect(identity()).toContain("- app: `/repo/app`");
	await api.botUpdate({ ...settings, id, maxWakes: 10 });
	expect(db.select().from(forkBots).get()?.freshChat).toBe(false);
	await api.botUpdate({ ...settings, id, name: "Grace", role: "Watch" });
	expect(db.select().from(forkBots).get()?.freshChat).toBe(true);
	expect(identity()).toContain("You are Grace");
	expect(home().name).toBe("Grace");
	expect(await api.botList()).toMatchObject([
		{ id, name: "Grace", state: "idle", queued: 0 },
	]);
	await expect(
		api.botCreate({ ...settings, projectIds: [crypto.randomUUID()] }),
	).rejects.toThrow("Project not found");
	await expect(
		api.botCreate({ ...settings, agent: { agent: "missing" } }),
	).rejects.toThrow("Agent configuration not found");
});

test("a bot asks from its folder, and the answer goes back to it", async () => {
	const { api, events, home, id } = await setup();
	await expect(
		api.botAsk({ workspaceId: "w", question: "Now?" }),
	).rejects.toThrow("not the home of a bot");
	const asked = await api.botAsk({
		workspaceId: home().id,
		question: "Which one first?",
		options: ["APP-1", "APP-2"],
	});
	expect((await api.botGet({ id })).questions).toMatchObject([
		{ id: asked.id, options: ["APP-1", "APP-2"] },
	]);
	await api.botAnswer({ questionId: asked.id, answer: "APP-2" });
	expect(events()).toMatchObject([
		{
			source: "answer",
			manual: true,
			text: "You asked: Which one first?\n\nAnswer: APP-2",
		},
	]);
	await expect(
		api.botAnswer({ questionId: asked.id, answer: null }),
	).rejects.toThrow("already closed");
	expect((await api.botGet({ id })).questions).toEqual([]);
});

test("an automation wakes its bot, also after an edit by an older app", async () => {
	const { api, events, id, rule } = await setup();
	const created = await api.automationCreate(rule);
	await expect(
		api.automationCreate({
			...rule,
			options: { ...rule.options, botId: crypto.randomUUID() },
		}),
	).rejects.toThrow("Choose another one");
	await api.automationUpdate({
		...rule,
		id: created.id,
		options: { sourceKind: "manual" },
	});
	const listed = async () =>
		(await api.automationList({})).find((row) => row.id === created.id);
	expect((await listed())?.options?.botId).toBe(id);
	await api.automationRunNow({ id: created.id, title: "Booking 7 is empty" });
	expect(events()).toMatchObject([
		{ source: "manual", title: "Booking 7 is empty", manual: true },
	]);
	expect(events()[0]?.text).toStartWith("Read it");

	await api.automationUpdate({
		...rule,
		id: created.id,
		options: { sourceKind: "manual", botId: null },
	});
	expect((await listed())?.options?.botId).toBeNull();
});

test("new matches of an automation wait for its bot, within the limit per target", async () => {
	const { api, ctx, events, id, rule } = await setup();
	const created = await api.automationCreate({
		...rule,
		options: { ...rule.options, targetLimit: 1 },
	});
	const woken: string[] = [];
	const scan = (key: string, target: string) =>
		forkScanAutomations(ctx, {
			now: Date.now,
			launch: () => Promise.reject(new Error("no agent starts here")),
			wakeBot: (botId) => woken.push(botId),
			sources: {
				manual: async () => [
					{
						key,
						target,
						title: `Booking ${target}`,
						url: null,
						workspaceId: null,
						occurredAt: null,
						context: `Booking ${target} is empty`,
						items: [{ key, text: "" }],
					},
				],
			},
		});
	await scan("old", "7");
	expect(events()).toEqual([]);
	await scan("new", "7");
	await scan("again", "7");
	expect(woken).toEqual([id]);
	expect(events()).toMatchObject([
		{ ruleId: created.id, target: "7", manual: false, state: "queued" },
	]);
	await api.automationEnable({ id: created.id, enabled: false });
	await api.automationEnable({
		id: created.id,
		enabled: true,
		backlog: "skip",
	});
	expect(events()[0]?.state).toBe("cancelled");
});

test("a deleted bot leaves its folder in the archive and pauses its automations", async () => {
	const { api, events, home, id, rule } = await setup();
	const created = await api.automationCreate(rule);
	await api.automationRunNow({ id: created.id, title: "Booking 7" });
	const { id: homeId, worktreePath } = home();
	await api.botDelete({ id });
	expect(await api.botList()).toEqual([]);
	expect(events()).toEqual([]);
	expect(existsSync(join(worktreePath, "MEMORY.md"))).toBe(true);
	const listed = (await api.automationList({})).find(
		(row) => row.id === created.id,
	);
	expect(listed?.options).toMatchObject({
		botId: id,
		pausedReason: "Ada was deleted. Choose another bot.",
	});
	await expect(
		api.automationEnable({ id: created.id, enabled: true }),
	).rejects.toThrow("Choose another one");
	await expect(
		api.botAsk({ workspaceId: homeId, question: "Now?" }),
	).rejects.toThrow("not the home of a bot");
});

test("a message reaches the agent of the bot through the host", async () => {
	const { agents, api, ctx, events, home, id } = await setup();
	open.push(startForkBots(ctx));
	await api.botMessage({ id, text: "What is open?\nTell me all." });
	await waitFor(() => agents[0]?.prompted.length === 1);
	expect(JSON.stringify(agents[0]?.prompted)).toContain("What is open?");
	expect(events()[0]?.title).toBe("What is open?");
	const chat = await api.botOpenChat({ id });
	expect(chat.workspaceId).toBe(home().id);
	expect(await api.botGet({ id })).toMatchObject({
		terminalId: chat.terminalId,
	});
	expect(agents).toHaveLength(1);
});
