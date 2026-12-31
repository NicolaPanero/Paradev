import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	FORK_FLOW_PRESETS,
	type ForkFlowAgent,
	type ForkFlowConfig,
} from "@superset/shared/fork-integrations";
import { forkAutomationFixture } from "../../../../test/helpers/fork-automation-fixture";
import { hostAgentConfigs, projects } from "../../../db/schema";
import {
	initTerminalBaseEnv,
	resetTerminalBaseEnvForTests,
} from "../../../terminal/env";
import { forkTasksRouter } from "./fork-integrations";

const PROJECT = "a0000001-0000-4000-8000-000000000001";
const FLOW: ForkFlowConfig = {
	steps: { ...FORK_FLOW_PRESETS.step_by_step, ticket: "off" },
	ticket: null,
	implementAgent: null,
	reviewAgent: null,
	implementPrompt: null,
	reviewPrompt: null,
	checkCommand: null,
	checkTries: 3,
	targetBranch: null,
	draft: false,
	language: null,
};
const sharedHome = process.env.SUPERSET_HOME_DIR;
let folder = "";

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "fork-flow-procedures-"));
	process.env.SUPERSET_HOME_DIR = folder;
	initTerminalBaseEnv({ PATH: "/usr/bin" });
});
afterEach(() => {
	resetTerminalBaseEnvForTests();
	if (sharedHome === undefined) delete process.env.SUPERSET_HOME_DIR;
	else process.env.SUPERSET_HOME_DIR = sharedHome;
	rmSync(folder, { recursive: true, force: true });
});

test("an agent without an account is not proposed for a review, and the error names it", async () => {
	const { ctx, db } = forkAutomationFixture({
		isAuthenticated: true,
		runtime: { chat: () => ({ live: { supports: () => true } }) },
	});
	db.insert(projects).values({ id: PROJECT, repoPath: "/repo/app" }).run();
	const agent = (id: string, label: string, env = {}) => ({
		id,
		presetId: id,
		command: id,
		promptTransport: "argv" as const,
		label,
		displayOrder: 0,
		envJson: JSON.stringify(env),
	});
	db.insert(hostAgentConfigs)
		.values([
			agent("claude", "Claude", { ANTHROPIC_API_KEY: "test" }),
			agent("codex", "Codex", { CODEX_HOME: "" }),
			agent("grok", "Grok"),
		])
		.run();
	const api = forkTasksRouter.createCaller(ctx);
	expect(await api.flowReviewers()).toEqual(["claude"]);

	const create = (author: string, reviewAgent: ForkFlowAgent | null) =>
		api.automationCreate({
			projectId: PROJECT,
			name: "By hand",
			jql: "",
			agent: author,
			prompt: "Find the cause",
			launch: { surface: "chat" },
			options: { sourceKind: "manual", flow: { ...FLOW, reviewAgent } },
		});
	const refused =
		"Codex has no account that works. Sign in, or choose another account or agent.";
	await expect(create("claude", { agent: "codex" })).rejects.toThrow(refused);
	await expect(create("codex", null)).rejects.toThrow(refused);
	expect(await create("claude", null)).toEqual({ id: expect.any(String) });
});
