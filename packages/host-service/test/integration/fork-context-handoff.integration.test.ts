import { afterEach, beforeEach, expect, test } from "bun:test";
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
import { join } from "node:path";
import { sessionLineageNodes } from "../../src/db/fork-schema";
import { hostAgentConfigs } from "../../src/db/schema";
import {
	initTerminalBaseEnv,
	resetTerminalBaseEnvForTests,
} from "../../src/terminal/env";
import { forkAccountRegistry } from "../../src/trpc/router/usage/fork-account-registry";
import { createTestHost, type TestHost } from "../helpers/createTestHost";
import { seedWorkspace } from "../helpers/seed";

const SESSION = "5b0e3c1a-7f2d-4c8e-9a61-2d4f8b7e1c90";
let dir: string;
let host: TestHost | undefined;

/**
 * A stand-in for txcript-transfer: 40 messages, each about 2,000 characters,
 * and every request logged. In "old" mode it rejects `all`, like an engine
 * released before the field.
 */
function installHelper(mode: "new" | "old") {
	const bin = join(dir, "superset-home", "bin");
	mkdirSync(bin, { recursive: true });
	const path = join(bin, "txcript-transfer");
	writeFileSync(
		path,
		`#!${process.execPath}
const request = JSON.parse(await Bun.stdin.text());
const log = ${JSON.stringify(join(dir, "requests.jsonl"))};
const fs = require("node:fs");
fs.appendFileSync(log, JSON.stringify(request) + "\\n");
if (${JSON.stringify(mode)} === "old" && "all" in request) {
	process.stderr.write(JSON.stringify({ error: "input_invalid" }));
	process.exit(1);
}
const end = Math.min(request.before ?? 40, 40);
const messages = [];
for (let index = 0; index < end; index++)
	messages.push({
		index,
		role: index % 2 ? "assistant" : "user",
		timestampMs: index,
		blocks: [
			{ type: "text", text: (index === 0 ? "ORIGINAL " : "") + "m" + index + " " + "x".repeat(2000) },
			{ type: "image", mediaType: "image/png", data: "SU1BR0VEQVRB" },
		],
	});
console.log(JSON.stringify({ protocolVersion: 1, engineVersion: "0.14.4-fork.24", truncated: false, nextBefore: null, messages }));
`,
	);
	chmodSync(path, 0o755);
}

function requests(): Array<Record<string, unknown>> {
	try {
		return readFileSync(join(dir, "requests.jsonl"), "utf8")
			.trim()
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line));
	} catch {
		return [];
	}
}

async function setup() {
	host = await createTestHost();
	const profile = join(dir, "claude-profile");
	host.db
		.insert(hostAgentConfigs)
		.values({
			id: "claude-config",
			presetId: "claude",
			label: "Claude",
			command: "claude",
			promptTransport: "argv",
			envJson: JSON.stringify({ CLAUDE_CONFIG_DIR: profile }),
			displayOrder: 0,
		})
		.run();
	const worktree = join(dir, "worktree");
	mkdirSync(worktree);
	const project = join(
		profile,
		"projects",
		worktree.replaceAll(/[^a-zA-Z0-9]/g, "-"),
	);
	mkdirSync(project, { recursive: true });
	writeFileSync(
		join(project, `${SESSION}.jsonl`),
		`${JSON.stringify({ type: "user", sessionId: SESSION })}\n`,
	);
	const workspaceId = seedWorkspace(host, {
		worktreePath: worktree,
		branch: "main",
		type: "session",
	}).id;
	const otherWorkspaceId = seedWorkspace(host, {
		worktreePath: worktree,
		branch: "other",
		type: "session",
	}).id;
	return { host, workspaceId, otherWorkspaceId };
}

const input = (workspaceId: string) => ({
	workspaceId,
	sourceTerminalId: crypto.randomUUID(),
	sourceConfigId: "claude-config",
	sourceSessionId: SESSION,
	targetModelId: null,
});

let previousHome: string | undefined;

/** Other suites in the same process repoint the home; this one owns its own. */
beforeEach(() => {
	dir = realpathSync(mkdtempSync(join(tmpdir(), "fork-context-handoff-")));
	previousHome = process.env.SUPERSET_HOME_DIR;
	process.env.SUPERSET_HOME_DIR = join(dir, "superset-home");
});

afterEach(async () => {
	await host?.dispose();
	host = undefined;
	process.env.SUPERSET_HOME_DIR = previousHome;
	rmSync(dir, { recursive: true, force: true });
});

test("a context handoff selects whole messages and its source can be read back only from its workspace", async () => {
	installHelper("new");
	const { host, workspaceId, otherWorkspaceId } = await setup();

	const handoff = await host.trpc.sessionTransfer.prepareContextFromChat.mutate(
		input(workspaceId),
	);
	expect(handoff.omitted).toBeGreaterThan(0);
	expect(handoff.included + handoff.omitted).toBe(40);
	expect(handoff.prompt).toContain("#0 User:\nORIGINAL m0");
	expect(handoff.prompt).toContain("#39 Claude:\nm39");
	expect(handoff.prompt).toContain("[image image/png, not included]");
	expect(handoff.prompt).not.toContain("SU1BR0VEQVRB");
	const source = handoff.prompt.match(
		new RegExp(
			`superset fork-handoff history --local --workspace ${workspaceId} --source ([0-9a-f-]{36}) --before <n>`,
		),
	)?.[1];
	expect(source).toBeDefined();
	expect(requests()[0]).toMatchObject({
		sourceAgent: "claude_code",
		sourceSessionId: SESSION,
		all: true,
	});

	const page = await host.trpc.sessionTransfer.handoffHistory.query({
		workspaceId,
		sourceNodeId: source ?? "",
		before: 10,
	});
	expect(page.messages).toBe(10);
	expect(page.nextBefore).toBeNull();
	expect(page.text).toContain("#9 Claude:");
	expect(page.text).not.toContain("SU1BR0VEQVRB");

	const readsBefore = requests().length;
	for (const denied of [
		{ workspaceId: otherWorkspaceId, sourceNodeId: source ?? "" },
		{ workspaceId, sourceNodeId: crypto.randomUUID() },
	])
		await expect(
			host.trpc.sessionTransfer.handoffHistory.query(denied),
		).rejects.toThrow("handoff_source_unavailable");
	expect(requests()).toHaveLength(readsBefore);

	await host.trpc.sessionTransfer.prepareContextFromChat.mutate(
		input(workspaceId),
	);
	expect(host.db.select().from(sessionLineageNodes).all()).toHaveLength(1);
});

test("an engine without the whole-session field fails the handoff and records nothing", async () => {
	installHelper("old");
	const { host, workspaceId } = await setup();
	await expect(
		host.trpc.sessionTransfer.prepareContextFromChat.mutate(input(workspaceId)),
	).rejects.toThrow("input_invalid");
	expect(host.db.select().from(sessionLineageNodes).all()).toHaveLength(0);
});

test("a chat is read from its account when that login no longer works, and never from another folder", async () => {
	installHelper("new");
	const { host, workspaceId } = await setup();
	const account = join(dir, "claude-profile");
	forkAccountRegistry().remember({
		agent: "claude",
		selection: account,
		credentialKind: "subscription",
		identity: null,
		email: null,
	});
	for (const env of [{}, { ANTHROPIC_API_KEY: "placeholder" }]) {
		host.db
			.update(hostAgentConfigs)
			.set({ envJson: JSON.stringify(env) })
			.run();
		const handoff =
			await host.trpc.sessionTransfer.prepareContextFromChat.mutate({
				...input(workspaceId),
				sourceAccountSelection: account,
			});
		expect(handoff.prompt).toContain("ORIGINAL m0");
	}
	await expect(
		host.trpc.sessionTransfer.prepareContextFromChat.mutate({
			...input(workspaceId),
			sourceAccountSelection: join(dir, "worktree"),
		}),
	).rejects.toThrow("account_selection_unavailable");
});

test("a chat can move to an agent that uses an API key, with no account selected", async () => {
	const { host, workspaceId } = await setup();
	const claude = join(dir, "claude");
	writeFileSync(claude, "#!/bin/sh\necho '99.0.0 (Claude Code)'\n");
	chmodSync(claude, 0o755);
	host.db
		.update(hostAgentConfigs)
		.set({ envJson: JSON.stringify({ ANTHROPIC_API_KEY: "placeholder" }) })
		.run();
	initTerminalBaseEnv({ PATH: `${dir}:/usr/bin:/bin` });
	try {
		const launch = await host.trpc.agents.prepareAcpLaunch.mutate({
			workspaceId,
			configId: "claude-config",
		});
		expect(launch).toMatchObject({
			agentConfigId: "claude-config",
			harness: "claude-acp",
		});
		expect(launch.accountSelection).toBeUndefined();
	} finally {
		resetTerminalBaseEnvForTests();
	}
});
