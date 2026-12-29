import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type ChatRuntime,
	FakeHarness,
	type HarnessFactoryOptions,
} from "@superset/chat-runtime";
import { createTestRuntime, waitFor } from "@superset/chat-runtime/testing";
import { eq } from "drizzle-orm";
import { forkAutomationFixture } from "../../test/helpers/fork-automation-fixture";
import { FLOW_CONFIG, sentryEvent } from "../../test/helpers/fork-flow-fixture";
import {
	createGitFixture,
	type GitFixture,
} from "../../test/helpers/git-fixture";
import { forkAutomationAttempts } from "../db/fork-schema";
import { hostAgentConfigs, workspaces } from "../db/schema";
import {
	initTerminalBaseEnv,
	resetTerminalBaseEnvForTests,
} from "../terminal/env";
import { TerminalAgentStore } from "../terminal-agents";
import {
	forkAutomationRule,
	forkSaveAutomationOptions,
} from "./fork-automation-engine";
import { forkReadFlowChat } from "./fork-flow-chat";
import { forkLaunchFlowAttempt } from "./fork-flow-launch";
import { forkFlowReport } from "./fork-flow-report";
import {
	forkCreateFlowRun,
	forkFlowRun,
	forkSaveFlowRun,
} from "./fork-flow-runs";

const ANALYSIS = "a0000001-0000-4000-8000-000000000001";
const CHANGE = "a0000002-0000-4000-8000-000000000002";

const open: {
	sqlite?: { close(): void };
	repo?: GitFixture;
	chat?: ChatRuntime;
}[] = [];
const sharedHome = process.env.SUPERSET_HOME_DIR;
let home = "";
beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "fork-flow-launch-"));
	process.env.SUPERSET_HOME_DIR = home;
	initTerminalBaseEnv({ PATH: "/usr/bin", ANTHROPIC_API_KEY: "test" });
});
afterEach(async () => {
	resetTerminalBaseEnvForTests();
	for (const { sqlite, repo, chat } of open.splice(0)) {
		await chat?.dispose();
		sqlite?.close();
		repo?.dispose();
	}
	if (sharedHome === undefined) delete process.env.SUPERSET_HOME_DIR;
	else process.env.SUPERSET_HOME_DIR = sharedHome;
	rmSync(home, { recursive: true, force: true });
});

function reply(id: string, text: string) {
	const turn = { id: `turn-${id}`, startedAtMs: 1 };
	return [
		{ kind: "turn" as const, turn: { ...turn, status: "running" as const } },
		{
			kind: "item" as const,
			turnId: turn.id,
			item: {
				id,
				kind: "agent_message" as const,
				text,
				startedAtMs: 1,
				completedAtMs: 1,
			},
		},
		{
			kind: "turn" as const,
			turn: { ...turn, status: "completed" as const, completedAtMs: 1 },
		},
	];
}

async function fixture() {
	const terminalAgentStore = new TerminalAgentStore();
	const harnesses: FakeHarness[] = [];
	const chat = createTestRuntime({
		observer: { started() {}, published() {}, stopped() {} },
		harnesses: new Map([
			[
				"claude-acp",
				(options: HarnessFactoryOptions) => {
					const harness = new FakeHarness({
						start: [
							{
								kind: "session",
								session: {
									status: "idle",
									harnessSessionId: `native-${options.sessionId}`,
								},
							},
						],
						turns: [
							reply(
								"m1",
								`\`\`\`paradev-result\n{"step":"analyze","code":"a0000001","status":"ready"}\n\`\`\``,
							),
							reply("m2", "Done"),
						],
					});
					harnesses.push(harness);
					return harness;
				},
			],
		]),
	});
	const repo = await createGitFixture();
	const base = forkAutomationFixture({
		runtime: { chat: () => chat },
		terminalAgentStore,
		git: async () => repo.git,
		forkTransport: async () => ({ entries: [] }),
	});
	open.push({ sqlite: base.sqlite, repo, chat });
	const { ctx, db } = base;
	db.insert(hostAgentConfigs)
		.values({
			id: "codex",
			presetId: "claude",
			command: "claude",
			promptTransport: "argv",
			label: "Claude",
			displayOrder: 0,
		})
		.run();
	db.update(workspaces)
		.set({ worktreePath: repo.repoPath })
		.where(eq(workspaces.id, "w"))
		.run();
	forkSaveAutomationOptions(ctx, "rule", {
		sourceKind: "manual",
		flow: FLOW_CONFIG,
	});
	const rule = forkAutomationRule(ctx, "rule");
	if (!rule) throw new Error("no rule");
	const { sentry: _sentry, ...event } = sentryEvent();
	const run = forkCreateFlowRun(
		ctx,
		rule,
		{ ...event, workspaceId: "w", context: "The booking page is empty" },
		{ now: 1, manual: true },
		{ step: "analyze" },
	);
	const queue = (
		id: string,
		values: Partial<typeof forkAutomationAttempts.$inferInsert>,
	) => {
		const saved = forkFlowRun(ctx, run.id);
		if (!saved) throw new Error("no run");
		forkSaveFlowRun(ctx, saved, { attemptId: id }, 1);
		return db
			.insert(forkAutomationAttempts)
			.values({
				id,
				ruleId: "rule",
				eventKey: "e",
				title: "e",
				prompt: "",
				workspaceId: "w",
				state: "launching",
				flowRunId: run.id,
				createdAt: 1,
				updatedAt: 1,
				...values,
			})
			.returning()
			.get();
	};
	const start = (attempt: ReturnType<typeof queue>) =>
		forkLaunchFlowAttempt(ctx, rule, attempt, () => false);
	const prompt = (index: number) =>
		JSON.stringify(harnesses[0]?.prompted[index] ?? null);
	return { base, chat, ctx, harnesses, prompt, queue, repo, run, start };
}

test("the next step of a flow goes on in the chat of the analysis", async () => {
	const { ctx, harnesses, prompt, queue, repo, run, start } = await fixture();
	const { terminalId } = await start(queue(ANALYSIS, { flowTask: "analyze" }));
	if (!terminalId) throw new Error("no chat");
	expect(prompt(0)).toContain("The booking page is empty");
	expect(prompt(0)).toContain("a0000001");
	expect(forkFlowRun(ctx, run.id)?.data).toMatchObject({
		base: (await repo.git.revparse(["HEAD"])).trim(),
		dirty: [],
		chats: { analyze: { terminalId } },
	});

	const target = { workspaceId: "w", terminalId, sessionId: null };
	const result = () =>
		forkFlowReport(forkReadFlowChat(ctx, target, "a0000001").messages, {
			kind: "analyze",
			code: "a0000001",
		});
	await waitFor(() => result() !== null);
	expect(result()?.report.status).toBe("ready");

	const next = await start(
		queue(CHANGE, { flowTask: "implement", continueTerminalId: terminalId }),
	);
	expect(next.terminalId).toBe(terminalId);
	expect(harnesses).toHaveLength(1);
	await waitFor(() => (harnesses[0]?.prompted.length ?? 0) === 2);
	expect(prompt(1)).toContain("The analysis is approved");
	expect(prompt(1)).not.toContain("The booking page is empty");
	expect(
		forkReadFlowChat(ctx, target, "a0000002").messages.join(),
	).not.toContain("a0000001");
});

test("an agent does not start for a flow that ended while it waited", async () => {
	const { base, ctx, harnesses, queue, run, start } = await fixture();
	const attempt = queue(ANALYSIS, { flowTask: "analyze" });
	const saved = forkFlowRun(ctx, run.id);
	if (saved) forkSaveFlowRun(ctx, saved, { state: "discarded" }, 2);
	await start(attempt);
	expect(harnesses).toHaveLength(0);
	expect(base.run(ANALYSIS)?.state).toBe("cancelled");
});
