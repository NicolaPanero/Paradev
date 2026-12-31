import { beforeEach, expect, mock, test } from "bun:test";
import type { ForkBotDetail } from "@superset/shared/fork-integrations";
import { invokeCommand } from "../../lib/fork/test-helpers";
import { withLocalHostService } from "../../lib/host/test-helpers";
import answer from "./answer/command";
import create from "./create/command";
import get from "./get/command";
import message from "./message/command";
import update from "./update/command";

const PROJECTS = [
	{ id: "p-shop", name: "Shop" },
	{ id: "p-site", name: "Site" },
];
const AGENTS = [
	{ id: "a-claude", presetId: "claude", command: "claude", label: "Claude" },
	{ id: "a-codex", presetId: "codex", command: "codex", label: "Codex" },
];
const ALDO: ForkBotDetail = {
	id: "b-aldo",
	name: "Aldo",
	face: "seed",
	role: "Looks after the shop",
	profile: "full",
	agent: { agent: "a-claude", model: "opus", accountSelection: "/claude/work" },
	worker: null,
	projectIds: ["p-shop", "p-site", "gone"],
	readOnlyProjects: ["p-site"],
	language: "Italiano",
	maxWakes: 40,
	maxWork: 3,
	state: "idle",
	paused: false,
	pausedReason: null,
	workingOn: null,
	limitResetsAt: null,
	workspaceId: "w-home",
	terminalId: null,
	lastReply: null,
	lastActiveAt: null,
	context: null,
	freshChat: false,
	wakesToday: 1,
	queued: 0,
	retryAt: null,
	failed: 0,
	questions: [
		{ id: "q-1", question: "Which theme?", options: ["Dark"], createdAt: 1 },
	],
	approvals: [
		{
			id: "request-1",
			projectId: "p-shop",
			projectName: "Shop",
			title: "Fix the cart",
			prompt: "…",
			createdAt: 1,
		},
	],
	work: [],
	pastWork: [],
	events: [],
	automations: [
		{
			id: "rule-1",
			name: "Morning",
			sourceKind: "schedule",
			enabled: true,
			schedule: {
				timeZone: "Europe/Rome",
				entries: [{ days: [1, 2, 3, 4, 5], times: ["09:00"], repeat: null }],
			},
		},
	],
	createdAt: 1,
};
const botCreate = mock(async (_input: Record<string, unknown>) => ({
	id: "b-aldo",
}));
let claudeAccess = "allowed";
let shown = ALDO;
const botUpdate = mock(async (_input: Record<string, unknown>) => ({}));
const botAnswer = mock(async (_input: Record<string, unknown>) => ({}));
const botMessage = mock(async (_input: Record<string, unknown>) => ({}));
let bots = [ALDO];
withLocalHostService("org-1", {
	"forkConnections.list": () => ({ connections: [] }),
	"project.list": () => PROJECTS,
	"settings.agentConfigs.list": () => AGENTS,
	"agents.accountOptions": ({ agent }) => [
		{ selection: `/${agent}/work`, label: "Work", alias: null },
	],
	"usage.launchAccount": () => ({
		environmentOverride: false,
		defaultSelection: "/claude/work",
	}),
	"forkTasks.botClaudeAccess": () => ({ state: claudeAccess }),
	"forkTasks.botList": () => bots,
	"forkTasks.botMessage": botMessage,
	"forkTasks.botGet": () => shown,
	"forkTasks.botCreate": botCreate,
	"forkTasks.botUpdate": botUpdate,
	"forkTasks.botAnswer": botAnswer,
});
beforeEach(() => {
	for (const call of [botCreate, botUpdate, botAnswer]) call.mockClear();
});

test("a new bot starts with the limits of the app, in a sandbox", async () => {
	await invokeCommand(create, {
		name: "Aldo",
		role: "Looks after the shop",
		project: ["shop"],
		agent: "claude",
		worker: "codex, model=gpt, account=Work",
		language: "Italiano",
	});
	expect(botCreate).toHaveBeenLastCalledWith({
		name: "Aldo",
		face: "Aldo",
		role: "Looks after the shop",
		profile: "developer",
		agent: { agent: "a-claude" },
		worker: {
			agent: "a-codex",
			model: "gpt",
			accountSelection: "/codex/work",
		},
		projectIds: ["p-shop"],
		readOnlyProjects: [],
		language: "Italiano",
		maxWakes: 40,
		maxWork: 3,
		maxDelegations: 10,
		maxRequests: 200,
		maxMinutes: 60,
	});
});

test("a bot in a sandbox says what only the user can do before it works", async () => {
	claudeAccess = "needed";
	const todo = async (profile: ForkBotDetail["profile"]) => {
		shown = {
			...ALDO,
			profile,
			agent: { agent: "a-claude" },
			questions: [],
			approvals: [],
		};
		const { data } = await invokeCommand<{
			waitsForUser: boolean;
			userMustDo?: string[];
		}>(get, {}, { bot: "aldo" });
		expect(data.waitsForUser).toBe(data.userMustDo !== undefined);
		return data.userMustDo;
	};
	expect(await todo("developer")).toEqual([
		"Authorize the Claude account Work for protected bots, only once: Bots > Aldo > Edit > Authorize. The bot cannot work before that.",
	]);
	expect(await todo("full")).toBeUndefined();
	claudeAccess = "allowed";
	expect(await todo("developer")).toBeUndefined();
	shown = ALDO;
});

test("full access needs the yes of the user", async () => {
	const options = { name: "Aldo", role: "Helps", profile: "full" };
	await expect(invokeCommand(create, options)).rejects.toThrow(
		"whole computer",
	);
	expect(botCreate).not.toHaveBeenCalled();
	await invokeCommand(create, { ...options, confirmFullAccess: true });
	expect(botCreate.mock.calls[0]?.[0]).toMatchObject({
		profile: "full",
		confirmFullAccess: true,
	});
});

test("a change keeps every setting that it does not name", async () => {
	await invokeCommand(update, { wakes: 100 }, { bot: "aldo" });
	expect(botUpdate).toHaveBeenLastCalledWith({
		id: "b-aldo",
		name: "Aldo",
		face: "seed",
		role: "Looks after the shop",
		profile: "full",
		confirmFullAccess: true,
		agent: ALDO.agent,
		worker: null,
		projectIds: ["p-shop", "p-site"],
		readOnlyProjects: ["p-site"],
		language: "Italiano",
		maxWakes: 100,
		maxWork: 3,
	});
	await invokeCommand(
		update,
		{ project: ["Shop"], agent: "codex", profile: "observer" },
		{ bot: "b-aldo" },
	);
	expect(botUpdate.mock.calls[1]?.[0]).toMatchObject({
		agent: { agent: "a-codex" },
		projectIds: ["p-shop"],
		readOnlyProjects: [],
		profile: "observer",
	});
	expect(botUpdate.mock.calls[1]?.[0]).not.toHaveProperty("confirmFullAccess");
});

test("a bot can only read its own projects", async () => {
	await expect(
		invokeCommand(
			update,
			{ project: ["Shop"], readOnlyProject: ["Site"] },
			{ bot: "aldo" },
		),
	).rejects.toThrow("Site is not a project of this bot");
	expect(botUpdate).not.toHaveBeenCalled();
});

test("a message to a stopped bot says that it waits", async () => {
	const write = async () =>
		(await invokeCommand(message, { prompt: "Hello" }, { bot: "aldo" }))
			.message;
	expect(await write()).toBe("Aldo got the message.");
	bots = [{ ...ALDO, stopped: true }];
	expect(await write()).toContain("fork-bots resume b-aldo");
	bots = [ALDO];
	expect(botMessage).toHaveBeenCalledTimes(2);
});

test("a bot is shown with names, and its requests are only for the user", async () => {
	const { data } = await invokeCommand(get, {}, { bot: "Aldo" });
	expect(data).toMatchObject({
		waitsForUser: true,
		agent: { agent: "Claude", model: "opus", account: "Work" },
		projects: ["Shop", "Site", "gone"],
		automations: [{ name: "Morning", when: ["mon-fri at 09:00"] }],
		questions: [{ id: "q-1", question: "Which theme?", options: ["Dark"] }],
		waitForApproval: [{ title: "Fix the cart", project: "Shop" }],
	});
});

test("a question gets an answer or is closed", async () => {
	const question = { question: "q-1" };
	await expect(invokeCommand(answer, {}, question)).rejects.toThrow(
		"No answer",
	);
	await invokeCommand(answer, { text: " Dark " }, question);
	expect(botAnswer).toHaveBeenLastCalledWith({
		questionId: "q-1",
		answer: "Dark",
	});
	await invokeCommand(answer, { close: true }, question);
	expect(botAnswer).toHaveBeenLastCalledWith({
		questionId: "q-1",
		answer: null,
	});
});
