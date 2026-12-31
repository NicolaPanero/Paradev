import {
	afterAll,
	beforeEach,
	expect,
	mock,
	setSystemTime,
	test,
} from "bun:test";
import {
	FORK_BOT_PROMPT,
	FORK_FLOW_PRESETS,
	FORK_RUN_TEMPLATES,
	type ForkAutomationRequest,
} from "@superset/shared/fork-integrations";
import { invokeCommand } from "../../lib/fork/test-helpers";
import { withLocalHostService } from "../../lib/host/test-helpers";
import choices from "./choices/command";
import create from "./create/command";
import decide from "./decide/command";
import preview from "./preview/command";
import runs from "./runs/command";
import update from "./update/command";

const PROJECTS = [
	{ id: "p-shop", name: "Shop" },
	{ id: "p-site", name: "Site" },
	{ id: "p-docs", name: "Docs" },
];
const repository = (provider: string, host: string, name: string) => ({
	projectId: `p-${name}`,
	repository: { provider, host, owner: "acme", name },
});
const CONNECTIONS = [
	{
		id: "jira-1",
		provider: "jira",
		label: "Work",
		site: "https://acme.atlassian.net",
		enabled: true,
		isDefault: true,
	},
	{ id: "sentry-1", provider: "sentry", label: "Acme", enabled: true },
];
const AGENTS = [
	{ id: "a-claude", presetId: "claude", command: "claude", label: "Claude" },
	{ id: "a-codex", presetId: "codex", command: "codex", label: "Codex" },
];
const BOTS = [
	{
		id: "b-aldo",
		name: "Aldo",
		projectIds: ["p-site"],
		agent: { agent: "a-codex" },
	},
];
let saved: Record<string, unknown>[] = [];
let reviewers: string[] = [];
const row = ({ options, launch, ...rule }: ForkAutomationRequest) => ({
	...rule,
	id: "rule-1",
	enabled: false,
	launch: launch
		? {
				model: null,
				effort: null,
				ultracode: null,
				accountSelection: null,
				...launch,
			}
		: null,
	options: {
		...options,
		sourceConfig: { ...options.schedule, sentry: options.sentry },
	},
	workspaceTags: options.workspaceTags,
	jiraStart: options.jiraStart ?? "inherit",
	queued: 0,
	running: 0,
	attention: 0,
	flows: null,
});
const automationCreate = mock(async (input: Record<string, unknown>) => {
	saved = [row(input as unknown as ForkAutomationRequest)];
	return { id: "rule-1" };
});
const automationUpdate = mock(async (_input: Record<string, unknown>) => ({
	ok: true,
}));
const automationEnable = mock(async (_input: Record<string, unknown>) => ({
	ok: true,
}));
const flowAction = mock(async (_input: Record<string, unknown>) => ({}));
const ticketTarget = mock(
	async ({ type, ...target }: Record<string, unknown>) => ({
		fields: {},
		...target,
		issueTypeId: type === "Bug" ? "10" : type,
	}),
);
const FLOW = {
	id: "flow-1",
	ruleId: "rule-1",
	ruleName: "Jira · APP",
	title: "APP-1 Fix the cart",
	url: null,
	state: "ready",
	step: "pull_request",
	actions: ["merge", "changes", "complete", "discard"],
	texts: ["analyze"],
	draft: null,
	updatedAt: Date.parse("2027-01-04T10:00:00Z"),
};
const ATTEMPT = {
	id: "run-1",
	ruleId: "rule-1",
	ruleName: "Nightly",
	title: "Nightly · 2027-01-04",
	url: null,
	state: "running",
	error: null,
	updatedAt: Date.parse("2027-01-04T11:00:00Z"),
};
withLocalHostService("org-1", {
	"forkConnections.list": () => ({ connections: CONNECTIONS }),
	"project.list": () => PROJECTS,
	"workspace.list": () => [{ id: "here", projectId: "p-site" }],
	"settings.agentConfigs.list": () => AGENTS,
	"agents.accountOptions": ({ agent }) => [
		{ selection: null, label: "CLI login", alias: null },
		{ selection: `/${agent}/work`, label: "Work", alias: "Work" },
	],
	"agents.modelCatalog": () => ({
		configOptions: [
			{ id: "mode", category: "mode", options: [{ id: "plan" }] },
			{ id: "model", category: "model", options: [{ id: "opus" }] },
			{ id: "effort", category: "thought_level", options: [{ id: "high" }] },
			{ id: "ultracode", category: "model_config", options: [{ id: "on" }] },
		],
	}),
	"forkScm.projects": () => [
		repository("github", "github.com", "shop"),
		repository("bitbucket", "bitbucket.org", "docs"),
	],
	"forkTasks.flowReviewers": () => reviewers,
	"forkTasks.botList": () => BOTS,
	"forkTasks.automationList": () => saved,
	"forkTasks.automationCreate": automationCreate,
	"forkTasks.automationUpdate": automationUpdate,
	"forkTasks.automationEnable": automationEnable,
	"forkTasks.automationPreview": () => [
		{ key: "1", title: "Secret plan", url: "https://jira/1", status: "start" },
	],
	"forkTasks.projectStatuses": () => [
		{ id: "3", name: "In Progress", category: "indeterminate" },
	],
	"forkTasks.ticketTarget": ticketTarget,
	"forkTasks.flowRuns": () => [FLOW],
	"forkTasks.automationAttempts": () => [ATTEMPT],
	"forkTasks.flowAction": flowAction,
});

const workspace = process.env.SUPERSET_WORKSPACE_ID;
afterAll(() => {
	if (workspace !== undefined) process.env.SUPERSET_WORKSPACE_ID = workspace;
	else delete process.env.SUPERSET_WORKSPACE_ID;
});
beforeEach(() => {
	delete process.env.SUPERSET_WORKSPACE_ID;
	saved = [];
	reviewers = ["a-claude", "a-codex"];
	for (const call of [automationCreate, automationUpdate, automationEnable])
		call.mockClear();
});

const created = () =>
	automationCreate.mock.calls[0]?.[0] as unknown as ForkAutomationRequest;

test("a schedule wakes a bot at each time that the words say", async () => {
	setSystemTime(new Date("2027-01-04T10:00:00Z"));
	const { data } = await invokeCommand<{ bot: string; note?: string }>(create, {
		on: "schedule",
		bot: "aldo",
		when: ["mon-fri at 09:00, 14:00", "sat every 2h from 08:00 to 12:00"],
		timezone: "Europe/Rome",
	});
	setSystemTime();
	expect(created()).toMatchObject({
		projectId: "p-site",
		agent: "a-codex",
		prompt: FORK_BOT_PROMPT,
		options: {
			sourceKind: "schedule",
			botId: "b-aldo",
			flow: null,
			schedule: {
				timeZone: "Europe/Rome",
				entries: [
					{ days: [1, 2, 3, 4, 5], times: ["09:00", "14:00"], repeat: null },
					{ days: [6], times: [], repeat: { every: 2, unit: "hours" } },
				],
			},
		},
	});
	expect(automationEnable).toHaveBeenLastCalledWith({
		id: "rule-1",
		enabled: true,
	});
	expect(data).toMatchObject({
		bot: "Aldo",
		when: ["mon-fri at 09:00, 14:00", "sat every 2h from 08:00 to 12:00"],
	});
	expect(data.note).toBeUndefined();
});

test("a flow from Jira takes the default account and another agent for the review", async () => {
	await invokeCommand(create, {
		on: "jira",
		project: "Shop",
		jql: "project = APP AND assignee = currentUser()",
		mode: "full-auto",
		agent: "claude",
		account: "work",
		check: "bun test",
		jiraStatus: "in progress",
		off: true,
	});
	expect(created()).toMatchObject({
		name: "Jira · APP",
		connectionId: "jira-1",
		projectId: "p-shop",
		agent: "a-claude",
		launch: { surface: "chat", accountSelection: "/claude/work" },
		options: {
			flow: {
				steps: { ...FORK_FLOW_PRESETS.full_auto, ticket: "off" },
				reviewAgent: { agent: "a-codex" },
				checkCommand: "bun test",
			},
			jiraStart: {
				projectKey: "APP",
				statusId: "3",
				statusName: "In Progress",
			},
		},
	});
	expect(automationEnable).not.toHaveBeenCalled();
});

test("an agent without a working account is not proposed for the review", async () => {
	reviewers = ["a-claude"];
	await invokeCommand(create, { on: "manual", project: "shop" });
	expect(created().options.flow?.reviewAgent).toBeNull();
});

test("the choices name the agents that can start and the options for their models", async () => {
	reviewers = ["a-claude"];
	const { data } = await invokeCommand<
		Record<"projects" | "agents" | "models", object[]>
	>(choices, { models: "claude" });
	expect(data.projects).toMatchObject([
		{ name: "Shop", repository: "github.com/acme/shop" },
		{ name: "Site", repository: "not on GitHub or Bitbucket" },
		{ name: "Docs", repository: "bitbucket.org/acme/docs" },
	]);
	expect(data.agents).toMatchObject([
		{ name: "Claude", canStart: true, accounts: ["Work"] },
		{ name: "Codex", canStart: false },
	]);
	expect(data.models).toEqual([
		{ option: "--model", values: [{ id: "opus" }] },
		{ option: "--effort", values: [{ id: "high" }] },
		{ option: "--ultracode" },
	]);
});

test("a flow says when its project cannot have a pull request", async () => {
	const note = async (options: Record<string, unknown>) =>
		(
			await invokeCommand<{ note?: string }>(create, {
				on: "manual",
				...options,
			})
		).data.note;
	expect(await note({ project: "Site" })).toContain("is not on GitHub");
	expect(await note({ project: "Docs" })).toContain("is not connected");
	expect(await note({ project: "Shop" })).toBeUndefined();
	expect(
		await note({ project: "Site", step: ["pull_request=off"] }),
	).toBeUndefined();
});

test("a flow keeps the language of its reports and shows it", async () => {
	const { data } = await invokeCommand(create, {
		on: "manual",
		project: "Shop",
		language: "Italiano",
	});
	expect(created().options.flow?.language).toBe("Italiano");
	expect(data).toMatchObject({ language: "Italiano", tag: "default" });
});

test("without a project, the one of the workspace is used", async () => {
	process.env.SUPERSET_WORKSPACE_ID = "here";
	await invokeCommand(create, { on: "manual" });
	expect(created()).toMatchObject({ projectId: "p-site" });
});

test("a change keeps every setting that it does not name", async () => {
	await invokeCommand(create, {
		on: "schedule",
		project: "Shop",
		when: ["daily at 08:00"],
		prompt: "Write the news",
		model: "opus",
		tag: ["news"],
	});
	await invokeCommand(
		update,
		{ late: "30m" },
		{ automation: "Schedule · Shop" },
	);
	expect(automationUpdate).toHaveBeenLastCalledWith({
		...created(),
		id: "rule-1",
		options: { ...created().options, catchupMinutes: 30 },
	});
	expect(created()).toMatchObject({
		prompt: "Write the news",
		launch: { model: "opus" },
		options: {
			workspaceTags: ["news"],
			retryLimit: FORK_RUN_TEMPLATES.schedule.retryLimit,
		},
	});
});

test("a wrong or missing choice says what to pass, and nothing is saved", async () => {
	const refused: [Record<string, unknown>, string][] = [
		[{ on: "schedule", project: "Shop" }, "No schedule"],
		[{ on: "manual", project: "Shp" }, 'There is no project "Shp"'],
		[{ on: "manual" }, "The automation is not complete"],
		[{ on: "jira", project: "Shop" }, "The automation is not complete"],
		[
			{
				on: "schedule",
				project: "Shop",
				when: ["daily at 9"],
				mode: "full-auto",
			},
			"starts a single run",
		],
		[
			{ on: "manual", project: "Shop", step: ["analyze=off"] },
			"is not a step of a flow",
		],
		[
			{ on: "pr-comments", project: "Shop", language: "Italiano" },
			"Only a flow has --language",
		],
	];
	for (const [options, reason] of refused)
		await expect(invokeCommand(create, options)).rejects.toThrow(reason);
	expect(automationCreate).not.toHaveBeenCalled();
});

test("an option that the automation would drop is refused", async () => {
	const when = ["daily at 09:00"];
	const refused: [Record<string, unknown>, string][] = [
		[{ on: "manual", when }, "--when"],
		[{ on: "manual", jql: "project = APP" }, "--jql"],
		[{ on: "manual", sentryProject: ["web"] }, "--sentry-project"],
		[{ on: "manual", pullRequestLimit: 3 }, "--pull-request-limit"],
		[{ on: "failed-checks", tag: ["fixes"] }, "--tag"],
		[{ on: "manual", bot: "Aldo", check: "bun test" }, "--check"],
		[{ on: "schedule", when, jiraStatus: "keep" }, "--jira-status"],
		[{ on: "schedule", when, reviewAgent: "codex" }, "--review-agent"],
		[
			{ on: "jira", jql: "project = APP", ticketProject: "APP" },
			"--ticket-project",
		],
		[{ on: "manual", mode: "once", step: ["implement=ask"] }, "--step"],
	];
	for (const [options, option] of refused)
		await expect(
			invokeCommand(create, { project: "Shop", ...options }),
		).rejects.toThrow(`${option} does nothing here`);
	expect(automationCreate).not.toHaveBeenCalled();
	await invokeCommand(create, {
		on: "manual",
		project: "Shop",
		mode: "once",
		ticketProject: "none",
		draft: false,
	});
	expect(automationCreate).toHaveBeenCalledTimes(1);
});

test("a field of the ticket changes without naming its project and type again", async () => {
	await invokeCommand(create, {
		on: "manual",
		project: "Shop",
		name: "Fix",
		ticketProject: "app",
		ticketType: "Bug",
	});
	await invokeCommand(
		update,
		{ ticketField: ["Severity=High"] },
		{ automation: "Fix" },
	);
	expect(ticketTarget).toHaveBeenLastCalledWith({
		connectionId: "jira-1",
		projectKey: "APP",
		type: "10",
		fields: { Severity: "High" },
	});
});

test("the preview hides the titles of an account that is closed to agents", async () => {
	await invokeCommand(create, {
		on: "jira",
		project: "Shop",
		jql: "project = APP",
	});
	const { data } = await invokeCommand<{ matches: unknown[] }>(
		preview,
		{},
		{ automation: "rule-1" },
	);
	expect(data.matches).toEqual([{ result: "starts a run" }]);
});

test("the runs come newest first, with what the user can decide", async () => {
	const all = await invokeCommand<{ id: string }[]>(runs, { limit: 20 });
	expect(all.data.map((run) => run.id)).toEqual(["run-1", "flow-1"]);
	const { data } = await invokeCommand(runs, { waiting: true, limit: 20 });
	expect(data).toMatchObject([
		{ id: "flow-1", actions: ["changes", "complete", "discard"] },
	]);
});

test("a decision goes to the run, but a merge stays with the user", async () => {
	const act = (run: string, action: string, options = {}) =>
		invokeCommand(decide, options, { run, action });
	await act("flow-1", "changes", { note: "Use the other API" });
	expect(flowAction).toHaveBeenLastCalledWith({
		runId: "flow-1",
		action: "changes",
		note: "Use the other API",
	});
	await expect(act("flow-1", "merge")).rejects.toThrow("merges");
	await expect(act("flow-1", "approve")).rejects.toThrow("cannot take");
	await expect(act("run-1", "retry")).rejects.toThrow("cannot take");
	await expect(act("run-1", "release", { note: "Wait" })).rejects.toThrow(
		"Only a flow takes a note",
	);
	await expect(act("flow-1", "complete", { note: "Fine" })).rejects.toThrow(
		"Nobody reads a note",
	);
	await expect(
		act("flow-1", "changes", { note: "Again", ticketTitle: "Cart" }),
	).rejects.toThrow("No ticket waits");
	expect(flowAction).toHaveBeenCalledTimes(1);
});
