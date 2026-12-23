import {
	FORK_FLOW_PRESETS,
	type ForkFlowConfig,
	type ForkPullRequest,
	type ForkSentryIssue,
} from "@superset/shared/fork-integrations";
import { desc, eq } from "drizzle-orm";
import {
	forkAutomationAttempts,
	forkFlowRuns,
	forkJiraAutomations,
} from "../../src/db/fork-schema";
import {
	forkAutomationRule,
	forkSaveAutomationOptions,
} from "../../src/fork-integrations/fork-automation-engine";
import type { ForkAutomationEvent } from "../../src/fork-integrations/fork-automation-sources";
import { createForkFlows } from "../../src/fork-integrations/fork-flow-driver";
import {
	forkCreateFlowRun,
	forkFlowAttempt,
	forkSaveFlowRun,
} from "../../src/fork-integrations/fork-flow-runs";
import { forkAutomationFixture } from "./fork-automation-fixture";

export const FLOW_CONFIG: ForkFlowConfig = {
	steps: FORK_FLOW_PRESETS.approve_fix,
	ticket: {
		connectionId: "jira",
		projectKey: "APP",
		issueTypeId: "1",
		fields: {},
	},
	implementAgent: null,
	reviewAgent: { agent: "claude" },
	implementPrompt: null,
	reviewPrompt: null,
	checkCommand: "make test",
	checkTries: 2,
	targetBranch: null,
	draft: false,
	language: null,
};

const issue: ForkSentryIssue = {
	id: "900",
	shortId: "APP-1A",
	title: "TypeError: date is null",
	culprit: "booking.find",
	url: "https://sentry.io/issues/900/",
	level: "error",
	count: 3,
	userCount: 2,
	firstSeen: "2026-10-01T08:00:00Z",
	lastSeen: "2026-10-02T08:00:00Z",
	status: "unresolved",
	substatus: "new",
	project: { id: "1", slug: "app", name: "App" },
};

export function sentryEvent(id = "900"): ForkAutomationEvent {
	return {
		key: id,
		target: id,
		title: `APP-${id} TypeError: date is null`,
		url: issue.url,
		workspaceId: null,
		occurredAt: null,
		context: "An error",
		items: [{ key: id, text: "" }],
		sentry: { ...issue, id },
	};
}

/** A flow whose agents, Git, Jira and pull requests are played by the test. */
export function forkFlowFixture(config: Partial<ForkFlowConfig> = {}) {
	const base = forkAutomationFixture();
	const { ctx, db } = base;
	const world = {
		now: 1_000_000,
		head: "base",
		dirty: [] as string[],
		busy: false,
		checks: [] as { ok: boolean; output: string }[],
		pullRequest: null as ForkPullRequest | null,
		branchPoint: null as string | null,
		calls: [] as string[],
		interrupted: [] as string[],
		chats: new Map<string, string[]>(),
		heardAt: new Map<string, number>(),
		fail: null as string | null,
		check: null as
			| ((signal: AbortSignal) => Promise<{ ok: boolean; output: string }>)
			| null,
	};
	const call = <T>(name: string, value: T): Promise<T> => {
		world.calls.push(name);
		return world.fail === name
			? Promise.reject(new Error(`${name} refused`))
			: Promise.resolve(value);
	};
	forkSaveAutomationOptions(ctx, "rule", {
		sourceKind: "sentry",
		flow: { ...FLOW_CONFIG, ...config },
	});
	const flows = createForkFlows(ctx, {
		now: () => world.now,
		stopped: () => false,
		kick: () => {},
		chat: ({ terminalId }) => ({
			messages: world.chats.get(terminalId) ?? [],
			busy: world.busy,
			error: null,
		}),
		heardAt: (terminalId) => world.heardAt.get(terminalId) ?? null,
		interrupt: (terminalId) => world.interrupted.push(terminalId),
		worktree: (workspaceId) => `/worktrees/${workspaceId}`,
		head: async () => world.head,
		dirty: async () => world.dirty,
		changes: async (_worktree, from) => ({
			base: from,
			head: world.head,
			files: [{ path: "a.ts", added: 1, removed: 0 }],
			more: 0,
		}),
		branchPoint: async () => world.branchPoint,
		check: async (_worktree, command, signal) => {
			world.calls.push(command);
			return world.check
				? world.check(signal)
				: (world.checks.shift() ?? { ok: true, output: "" });
		},
		findTicket: () => call("find ticket", null),
		draftTicket: () =>
			call("draft", { summary: "Date is null", description: "An error" }),
		createTicket: (_flow, draft) =>
			call("create ticket", {
				connectionId: "jira",
				taskId: "501",
				key: "APP-501",
				title: draft.summary,
				url: "https://jira.example/browse/APP-501",
			}),
		openPullRequest: () =>
			call("open pull request", pullRequest("open", world.head)),
		readPullRequest: () => call("read pull request", world.pullRequest),
		mergePullRequest: (_flow, method) =>
			call(
				`merge ${method}`,
				world.pullRequest ?? pullRequest("merged", world.head),
			),
	});
	const rule = () => {
		const found = forkAutomationRule(ctx, "rule");
		if (!found) throw new Error("no rule");
		return found;
	};
	const start = async (
		options: { manual?: boolean } = {},
		event = sentryEvent(),
	) => {
		const run = forkCreateFlowRun(ctx, rule(), event, {
			now: world.now,
			...options,
		});
		flows.advance(run.id);
		await flows.idle();
		return run.id;
	};
	const run = (id?: string) => {
		const row = db
			.select()
			.from(forkFlowRuns)
			.where(id ? eq(forkFlowRuns.id, id) : undefined)
			.orderBy(desc(forkFlowRuns.createdAt))
			.get();
		if (!row) throw new Error("no run");
		return row;
	};
	const attempt = () => {
		const row = forkFlowAttempt(ctx, run());
		if (!row) throw new Error("no agent waits");
		return row;
	};
	const look = async (seconds = 0) => {
		world.now += seconds * 1000;
		flows.advance();
		await flows.idle();
	};
	/** What the queue does when it starts the agent. */
	const launch = () => {
		const current = attempt();
		const kind = current.flowTask ?? "analyze";
		const terminalId = current.continueTerminalId ?? `chat-${kind}`;
		const { data } = run();
		forkSaveFlowRun(
			ctx,
			run(),
			{
				workspaceId: "w",
				data: {
					base: data.base ?? world.head,
					dirty: data.dirty ?? world.dirty,
					chats: { ...data.chats, [kind]: { terminalId, sessionId: null } },
				},
			},
			world.now,
		);
		db.update(forkAutomationAttempts)
			.set({
				state: "running",
				terminalId,
				workspaceId: "w",
				updatedAt: world.now,
			})
			.where(eq(forkAutomationAttempts.id, current.id))
			.run();
		return { ...current, terminalId };
	};
	const say = (terminalId: string, text: string) =>
		world.chats.set(terminalId, [...(world.chats.get(terminalId) ?? []), text]);
	const block = (values: Record<string, unknown>) => {
		const current = attempt();
		return `\`\`\`paradev-result\n${JSON.stringify({
			step: current.flowTask,
			code: current.id.slice(0, 8),
			...values,
		})}\n\`\`\``;
	};
	/** Starts the agent that waits and lets it end its turn. */
	const answer = async (result: Record<string, unknown> | string) => {
		const { id, terminalId } = launch();
		say(terminalId, typeof result === "string" ? result : block(result));
		db.update(forkAutomationAttempts)
			.set({ state: "agent_done", updatedAt: world.now })
			.where(eq(forkAutomationAttempts.id, id))
			.run();
		await look(1);
	};
	const act: typeof flows.act = async (...args) => {
		await flows.act(...args);
		await flows.idle();
	};
	const pause = () =>
		db
			.update(forkJiraAutomations)
			.set({ enabled: false })
			.where(eq(forkJiraAutomations.id, "rule"))
			.run();
	return {
		...base,
		world,
		flows,
		rule,
		start,
		run,
		attempt,
		look,
		launch,
		say,
		block,
		answer,
		act,
		pause,
	};
}

export function pullRequest(
	state: ForkPullRequest["state"],
	headCommit = "c1",
): ForkPullRequest {
	return {
		repository: {
			provider: "github",
			host: "github.com",
			owner: "team",
			name: "app",
		},
		connectionId: "github",
		number: 7,
		title: "Fix the date",
		description: "",
		url: "https://github.com/team/app/pull/7",
		state,
		author: "ada",
		sourceBranch: "fix/date",
		targetBranch: "main",
		headCommit,
		updatedAt: "2026-10-02T08:00:00Z",
	};
}
