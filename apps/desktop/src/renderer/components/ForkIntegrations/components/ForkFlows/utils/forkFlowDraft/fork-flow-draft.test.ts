import { expect, test } from "bun:test";
import {
	FORK_FLOW_PRESETS,
	FORK_FLOW_PROMPTS,
	type ForkBot,
	type ForkFlowTicketTarget,
} from "@superset/shared/fork-integrations";
import type { ForkListedRule } from "../../types";
import { FORK_BOT_PROMPT } from "../forkAutomationTemplates";
import {
	forkDraftOfRule,
	forkFilledDraft,
	forkFlowConfigOf,
	forkFlowGap,
	forkFlowRequest,
	forkFlowSteps,
	forkNewDraft,
	forkReviewerFor,
	forkWithBot,
	forkWithSteps,
} from "./forkFlowDraft";

const ticket: ForkFlowTicketTarget = {
	connectionId: "jira",
	projectKey: "APP",
	issueTypeId: "10004",
	fields: {},
};
const saved = { name: "Sentry · shop", language: null };

test("a flow from Sentry needs a connection, a project, a ticket target and an agent, in that order", () => {
	const draft = forkNewDraft("sentry", { hasJira: true });
	expect(draft.steps).toEqual(FORK_FLOW_PRESETS.approve_fix);
	expect(forkFlowGap(draft)).toBe("connection");
	const connected = { ...draft, connectionId: "sentry" };
	expect(forkFlowGap(connected)).toBe("project");
	const placed = { ...connected, projectId: "project" };
	expect(forkFlowGap(placed)).toBe("ticket");
	const filed = { ...placed, ticket };
	expect(forkFlowGap(filed)).toBe("agent");
	expect(
		forkFlowGap({ ...filed, agent: { agent: "claude", surface: "chat" } }),
	).toBeNull();
});

test("without Jira the ticket step is off and the flow can still be saved", () => {
	const draft = forkNewDraft("sentry", {
		hasJira: false,
		connectionId: "sentry",
		projectId: "project",
		agent: { agent: "claude", surface: "chat" },
	});
	expect(draft.steps?.ticket).toBe("off");
	expect(forkFlowGap(draft)).toBeNull();
	expect(forkFlowRequest(draft, saved).options.flow).toMatchObject({
		steps: { ticket: "off", implement: "ask" },
		ticket: null,
		implementPrompt: null,
	});
});

test("a Jira issue already is the ticket, so its flow makes none", () => {
	const draft = forkNewDraft("jira", { hasJira: true, jql: "project = APP" });
	const steps = forkFlowSteps("full_auto", true);
	expect(draft.steps?.ticket).toBe("off");
	expect(forkFlowConfigOf({ ...draft, steps, ticket }, null)).toMatchObject({
		steps: { ticket: "off", implement: "auto" },
		ticket: null,
	});
});

test("a single run gets its own instructions unless the user wrote some", () => {
	const draft = forkNewDraft("jira", { hasJira: true });
	const single = forkWithSteps(draft, null);
	expect(single.prompt).toContain("do not change its status");
	expect(single.jiraStart).toBe("keep");
	expect(forkWithSteps(single, draft.steps)).toEqual(draft);
	const own = forkWithSteps({ ...draft, prompt: "Use /jira-fix" }, null);
	expect(own.prompt).toBe("Use /jira-fix");
});

const rule = {
	id: "rule",
	connectionId: "jira",
	projectId: "project",
	name: "Triage",
	jql: "project = APP",
	agent: "grok",
	prompt: "Use /jira-fix",
	workspaceTags: ["triage"],
	jiraStart: "keep",
	launch: { surface: "terminal", model: "grok-4.7" },
	options: {
		sourceKind: "jira",
		flow: null,
		sourceConfig: {},
		refire: "status_change",
		verifyCommand: "bun test",
		retryLimit: 2,
		targetLimit: null,
		catchupMinutes: 60,
	},
} as unknown as ForkListedRule;

test("saving an automation without changes sends what it had", () => {
	expect(forkFlowRequest(forkDraftOfRule(rule), saved)).toEqual({
		connectionId: "jira",
		projectId: "project",
		name: "Triage",
		jql: "project = APP",
		agent: "grok",
		prompt: "Use /jira-fix",
		launch: {
			surface: "terminal",
			model: "grok-4.7",
			effort: undefined,
			accountSelection: undefined,
		},
		options: {
			sourceKind: "jira",
			flow: null,
			botId: null,
			jiraStart: "keep",
			workspaceTags: ["triage"],
			refire: "status_change",
			catchupMinutes: 60,
			verifyCommand: "bun test",
			retryLimit: 2,
			targetLimit: null,
		},
	});
});

test("an automation that becomes a flow keeps its instructions and its check, and works in a chat", () => {
	const request = forkFlowRequest(
		forkWithSteps(forkDraftOfRule(rule), forkFlowSteps("approve_fix", false)),
		{ name: "", language: "Italiano" },
	);
	expect(request.prompt).toBe("Use /jira-fix");
	expect(request.launch?.surface).toBe("chat");
	expect(request.options.verifyCommand).toBeNull();
	expect(request.options.flow).toMatchObject({
		checkCommand: "bun test",
		language: "Italiano",
	});
});

test("a flow read back from the host saves the same settings", () => {
	const draft = forkNewDraft("sentry", {
		hasJira: true,
		connectionId: "sentry",
		projectId: "project",
		ticket,
		agent: { agent: "claude", surface: "chat" },
		reviewAgent: { agent: "codex" },
		implementPrompt: "Use the house style",
		targetBranch: "develop",
	});
	const request = forkFlowRequest(draft, saved);
	const { flow, sentry, ...options } = request.options;
	const listed = {
		...request,
		workspaceTags: null,
		jiraStart: "inherit",
		options: { ...options, flow, sourceConfig: { sentry } },
	} as unknown as ForkListedRule;
	expect(flow?.reviewPrompt).toBeNull();
	expect(forkDraftOfRule(listed).reviewPrompt).toBe(FORK_FLOW_PROMPTS.review);
	expect(forkFlowRequest(forkDraftOfRule(listed), saved)).toEqual(request);
});

test("the reviewer is another agent, not a second profile of the author", () => {
	const agents = [
		{ id: "claude", launchPresetId: "claude" },
		{ id: "claude-work", launchPresetId: "claude" },
		{ id: "codex", launchPresetId: "codex" },
	];
	expect(forkReviewerFor(agents, "claude")).toEqual({ agent: "codex" });
	expect(forkReviewerFor(agents.slice(0, 2), "claude")).toBeNull();
});

test("an automation that wakes a bot starts no agent and keeps no flow", () => {
	const draft = forkNewDraft("sentry", {
		hasJira: true,
		connectionId: "sentry",
		projectId: "project",
	});
	const waiting = forkWithBot(draft, "");
	expect(waiting.prompt).toBe(FORK_BOT_PROMPT);
	expect(forkFlowGap(waiting)).toBe("bot");
	const request = forkFlowRequest(
		{
			...forkWithBot(waiting, "ada"),
			agent: { agent: "codex", surface: "chat" },
		},
		saved,
	);
	expect(request).toMatchObject({ agent: "codex", prompt: FORK_BOT_PROMPT });
	expect(request.launch).toBeUndefined();
	expect(request.options).toMatchObject({
		botId: "ada",
		flow: null,
		verifyCommand: null,
	});
	expect(forkWithBot(waiting, null)).toEqual(draft);
});

test("a pull request can wake a bot more often than it starts an agent", () => {
	const draft = forkNewDraft("pr_comments", { hasJira: false });
	expect(draft.targetLimit).toBe(5);
	expect(forkWithBot(draft, "ada").targetLimit).toBeNull();
	expect(forkWithBot({ ...draft, targetLimit: 9 }, "ada").targetLimit).toBe(9);
});

const ada = {
	id: "ada",
	agent: { agent: "codex" },
	projectIds: ["removed", "shop"],
} as unknown as ForkBot;
const known = {
	bots: [ada],
	accounts: [],
	projects: [{ id: "website" }, { id: "shop" }],
	agents: [],
	preferred: "claude",
};

test("a bot gives its automation the first of its projects that still exists", () => {
	const draft = forkNewDraft("schedule", { hasJira: false, botId: "ada" });
	const filled = forkFilledDraft(draft, known);
	expect(filled).toMatchObject({
		projectId: "shop",
		agent: { agent: "codex" },
	});
	expect(forkFlowGap(filled)).toBeNull();
	const alone = { ...ada, projectIds: ["removed"] };
	expect(forkFilledDraft(draft, { ...known, bots: [alone] }).projectId).toBe(
		"website",
	);
});

test("the pull requests that wake a bot are of a project that the user chooses", () => {
	const draft = forkNewDraft("ci_failure", { hasJira: false, botId: "ada" });
	expect(forkFlowGap(forkFilledDraft(draft, known))).toBe("project");
});

test("an automation that moves to a bot keeps its own agent for later", () => {
	const draft = forkWithBot(forkDraftOfRule(rule), "ada");
	expect(forkFilledDraft(draft, known).agent).toMatchObject({
		agent: "grok",
		model: "grok-4.7",
	});
});
