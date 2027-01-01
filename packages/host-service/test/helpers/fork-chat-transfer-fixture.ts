import { Database } from "bun:sqlite";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { claudeProjectDirName } from "@superset/agent-setup/claude-project-links";
import {
	FakeHarness,
	type FakeHarnessScript,
	type HarnessFactoryOptions,
} from "@superset/chat-runtime";
import { createTestRuntime } from "@superset/chat-runtime/testing";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import type { HostDb } from "../../src/db";
import { ensureForkTables } from "../../src/db/fork-tables";
import * as schema from "../../src/db/schema";
import {
	initTerminalBaseEnv,
	resetTerminalBaseEnvForTests,
} from "../../src/terminal/env";
import { TerminalAgentStore } from "../../src/terminal-agents";
import { sessionTransferRouter } from "../../src/trpc/router/session-transfer";
import type { HostServiceContext } from "../../src/types";

export const WORKSPACE = "11111111-1111-4111-8111-111111111111";
export const CODEX_CHAT = "33333333-3333-4333-8333-333333333333";
export const CLAUDE_COPY = "44444444-4444-4444-8444-444444444444";

const HOMES = ["SUPERSET_HOME_DIR", "CODEX_HOME", "CLAUDE_CONFIG_DIR"] as const;

function executable(path: string, code: string) {
	writeFileSync(path, `#!${process.execPath}\n${code}\n`);
	chmodSync(path, 0o755);
	return path;
}

class AgentWithSettings extends FakeHarness {
	readonly chosen: string[] = [];
	async setConfigOption(configId: string, value: string): Promise<boolean> {
		this.chosen.push(`${configId}=${value}`);
		return true;
	}
}

const idle = (): FakeHarnessScript => ({
	start: [{ kind: "session", session: { status: "idle" } }],
	turns: [[]],
});

/**
 * A computer with a Codex chat on the disk and Claude with an API key. The
 * stand-ins for txcript list that chat and write its Claude copy.
 */
export function chatTransferFixture({ refuses = "" } = {}) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "fork-chat-transfer-")));
	const saved = HOMES.map((key) => [key, process.env[key]] as const);
	const bin = join(dir, "home", "bin");
	const commands = join(dir, "commands");
	const repo = join(dir, "repo");
	const codex = join(dir, "codex");
	const claude = join(dir, "claude");
	process.env.SUPERSET_HOME_DIR = join(dir, "home");
	process.env.CODEX_HOME = codex;
	process.env.CLAUDE_CONFIG_DIR = claude;
	const requests = join(dir, "requests.jsonl");
	const day = join(codex, "sessions", "2027", "01", "04");
	const copies = join(claude, "projects", claudeProjectDirName(repo));
	for (const path of [bin, commands, repo, day, copies])
		mkdirSync(path, { recursive: true });
	writeFileSync(requests, "");
	writeFileSync(
		join(day, `rollout-2027-01-04T10-00-00-${CODEX_CHAT}.jsonl`),
		`${JSON.stringify({ type: "session_meta", payload: { id: CODEX_CHAT, cwd: repo } })}\n`,
	);
	const listed = [
		{
			id: CODEX_CHAT,
			cwd: repo,
			title: "Fix the cart",
			harness: "codex",
			timestamp: "2027-01-04T10:00:00Z",
		},
	];
	executable(
		join(bin, "txcript-cli"),
		`console.log(process.argv.includes("codex") ? ${JSON.stringify(JSON.stringify(listed))} : "[]");`,
	);
	executable(
		join(bin, "txcript-transfer"),
		`const fs = require("node:fs");
const [, , mode = "copy"] = process.argv;
const answer = (value) =>
	console.log(JSON.stringify({ protocolVersion: 1, engineVersion: "0.14.4-fork.1", ...value }));
if (mode === "capabilities") {
	answer({ conversionOnly: true, verifiedAdapters: ["claude_code", "codex"], declaredAdapters: [] });
	process.exit(0);
}
const request = JSON.parse(fs.readFileSync(0, "utf8"));
fs.appendFileSync(${JSON.stringify(requests)}, JSON.stringify({ mode, ...request }) + "\\n");
if (mode === "history") {
	const blocks = [{ type: "text", text: "Fix the cart" }];
	answer({ truncated: false, nextBefore: null, messages: [{ index: 0, role: "user", timestampMs: 0, blocks }] });
	process.exit(0);
}
if (${JSON.stringify(refuses)}) {
	console.error(JSON.stringify({ error: ${JSON.stringify(refuses)} }));
	process.exit(1);
}
const reference = ${JSON.stringify(join(copies, `${CLAUDE_COPY}.jsonl`))};
fs.writeFileSync(reference, "{}\\n");
answer({ targetAgent: "claude_code", targetSessionId: "${CLAUDE_COPY}", reference, cwd: request.cwd, messageCount: 1, warnings: [] });`,
	);

	const sqlite = new Database(":memory:");
	const db = drizzle(sqlite, { schema }) as unknown as HostDb;
	migrate(db as never, {
		migrationsFolder: resolve(import.meta.dir, "../../drizzle"),
	});
	ensureForkTables(sqlite);
	db.insert(schema.projects).values({ id: "project", repoPath: repo }).run();
	db.insert(schema.workspaces)
		.values({
			id: WORKSPACE,
			projectId: "project",
			worktreePath: repo,
			branch: "main",
			name: "fixture",
		})
		.run();
	for (const [displayOrder, [presetId, label, env]] of [
		["codex", "Codex", {}] as const,
		["claude", "Claude", { ANTHROPIC_API_KEY: "invented" }] as const,
		["gemini", "Gemini", {}] as const,
	].entries())
		db.insert(schema.hostAgentConfigs)
			.values({
				id: `${presetId}-config`,
				presetId,
				label,
				command: presetId,
				promptTransport: "argv",
				resumeArgsJson: JSON.stringify(["resume"]),
				envJson: JSON.stringify(env),
				displayOrder,
			})
			.run();
	executable(join(commands, "claude"), `console.log("99.0.0");`);
	initTerminalBaseEnv({ PATH: `${commands}:/usr/bin:/bin` });

	const launches: HarnessFactoryOptions[] = [];
	const started: { harness: string; agent: AgentWithSettings }[] = [];
	/** What each agent does. Change it before the agent starts. */
	const scripts: Record<"codex-acp" | "claude-acp", FakeHarnessScript> = {
		"codex-acp": idle(),
		"claude-acp": idle(),
	};
	const start = (harness: keyof typeof scripts) =>
		[
			harness,
			(options: HarnessFactoryOptions) => {
				const agent = new AgentWithSettings(scripts[harness]);
				launches.push(options);
				started.push({ harness, agent });
				return agent;
			},
		] as const;
	const runtime = createTestRuntime({
		harnesses: new Map([start("codex-acp"), start("claude-acp")]),
	});
	const terminalAgentStore = new TerminalAgentStore();
	const tabs: unknown[] = [];
	const desktopApp = Bun.serve({
		port: 0,
		async fetch(request) {
			const { op } = (await request.json()) as { op: unknown };
			tabs.push(op);
			return Response.json({ layout: { tabs: [] } });
		},
	});
	const caller = sessionTransferRouter.createCaller({
		db,
		organizationId: "org",
		runtime: { chat: () => runtime },
		terminalAgentStore,
		browserBridge: { url: desktopApp.url.origin, secret: "invented" },
		isAuthenticated: true,
	} as unknown as HostServiceContext);

	return {
		/** The tabs that the desktop app was asked to open. */
		tabs,
		repo,
		runtime,
		scripts,
		launches,
		caller,
		terminalAgentStore,
		/** What the stand-in for the converter was asked. */
		requests: (): Record<string, unknown>[] =>
			readFileSync(requests, "utf8")
				.split("\n")
				.filter(Boolean)
				.map((line) => JSON.parse(line)),
		/** The settings that an agent was told to use. */
		settings: (harness: keyof typeof scripts) =>
			started
				.filter((entry) => entry.harness === harness)
				.flatMap(({ agent }) => agent.chosen),
		/** The messages that an agent got. */
		messages: (harness: keyof typeof scripts) =>
			started
				.filter((entry) => entry.harness === harness)
				.flatMap(({ agent }) => agent.prompted.flat())
				.map((content) => (content.type === "text" ? content.text : "")),
		async close() {
			await runtime.dispose();
			await desktopApp.stop(true);
			resetTerminalBaseEnvForTests();
			for (const [key, value] of saved)
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			rmSync(dir, { recursive: true, force: true });
		},
	};
}
