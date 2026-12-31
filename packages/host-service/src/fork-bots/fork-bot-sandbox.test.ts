import { afterEach, expect, mock, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { resolveAppHomeDir } from "@superset/agent-setup";
import type {
	AdapterEvent,
	HarnessAdapter,
	HarnessFactoryOptions,
} from "@superset/chat-runtime";
import {
	createTestRuntime,
	journalEnvelopes,
	waitFor,
} from "@superset/chat-runtime/testing";
import { forkIsGuardedChat } from "@superset/shared/fork-integrations";
import { forkBotFixture } from "../../test/helpers/fork-bot-fixture";
import { ACP_HARNESSES, type AcpHarness } from "../chat-v3/acpCatalogue";
import { acpHarnessFactory } from "../chat-v3/acpHarnesses";
import type { AcpLaunch } from "../chat-v3/acpLaunch";
import { forkMoveWorkspaceChat } from "../chat-v3/forkMoveChatSession";
import { forkChatLogins } from "../chat-v3/forkRelaunchAccount";
import { forkBots, forkBotWork } from "../db/fork-schema";
import { projects } from "../db/schema";
import type { HostServiceContext } from "../types";
import {
	forkAssertBotAccount,
	forkBotSandbox,
	forkSandboxProfile,
} from "./fork-bot-sandbox";
import { FORK_BLOCKED_TURN } from "./fork-bot-turn";
import { forkIsBotWorktree } from "./fork-bot-worktrees";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
	for (const clean of cleanup.splice(0)) await clean();
});

function folders(...names: string[]) {
	const base = mkdtempSync(join(tmpdir(), "bot-sandbox-"));
	cleanup.push(() => rmSync(base, { recursive: true, force: true }));
	for (const name of names) mkdirSync(join(base, name));
	return base;
}

const shell = (cwd: string, script: string, profile: string) =>
	spawnSync("/usr/bin/sandbox-exec", ["-p", profile, "/bin/sh", "-c", script], {
		cwd,
		env: { PATH: "/usr/bin:/bin" },
		encoding: "utf8",
	});

const onMac = test.skipIf(process.platform !== "darwin");

onMac("macOS restricts reads and writes to the assigned paths", () => {
	const base = folders("project", "worker");
	writeFileSync(join(base, "project", "issue"), "ticket");
	writeFileSync(join(base, "project", ".env.local"), "fixture");
	writeFileSync(join(base, "private"), "other");
	const probe = shell(
		base,
		"cat project/issue > worker/result || exit 1; if cat private; then exit 2; fi; if echo changed > project/issue; then exit 3; fi; if cat project/.env.local; then exit 4; fi; exit 0",
		forkSandboxProfile({
			read: [join(base, "project")],
			write: [join(base, "worker")],
			run: [],
			port: 12345,
		}),
	);
	expect(probe.status, probe.stderr).toBe(0);
	expect(readFileSync(join(base, "worker", "result"), "utf8")).toBe("ticket");
});

/** Such code could read the secrets of the user's other programs. */
onMac("a protected agent cannot start or load code of its own", () => {
	const worker = join(folders("worker"), "worker");
	const [version] = readdirSync("/usr/lib/zsh");
	copyFileSync(
		`/usr/lib/zsh/${version}/zsh/files.so`,
		join(worker, "files.so"),
	);
	copyFileSync("/bin/ls", join(worker, "tool"));
	writeFileSync(join(worker, "script"), "#!/bin/sh\necho script\n", {
		mode: 0o700,
	});
	const load = `/bin/zsh -fc 'module_path=("$PWD"); zmodload files && echo library'`;
	const outside = spawnSync("/bin/sh", ["-c", load], {
		cwd: worker,
		encoding: "utf8",
	});
	expect(outside.stdout).toBe("library\n");
	const probe = shell(
		worker,
		`${load}
./tool > /dev/null && echo tool
./script
/usr/bin/perl -e 'print "perl"'
/usr/bin/python3 -c 'print("python")'
/usr/bin/osascript -e '"osascript"'
/usr/sbin/sysctl -n kern.ostype
sh ./script`,
		forkSandboxProfile({ read: [], write: [worker], run: [], port: 12345 }),
	);
	expect(probe.stdout, probe.stderr).toBe("script\n");
});

onMac(
	"only the client itself runs its scripts and reaches the relay",
	async () => {
		const server = createServer();
		cleanup.push(() => server.close());
		await new Promise<void>((resolve) => {
			server.listen(0, "127.0.0.1", () => resolve());
		});
		const { port } = server.address() as AddressInfo;
		const worker = join(folders("worker"), "worker");
		const connect = `/bin/bash -c 'exec 3<>/dev/tcp/127.0.0.1/${port} && echo command connects'`;
		writeFileSync(
			join(worker, "client.js"),
			`const { spawnSync } = require("node:child_process");
const socket = require("node:net").connect(${port}, "127.0.0.1", () => {
	console.log("client connects");
	socket.destroy();
	const again = spawnSync("/bin/sh", ["-c", '"$0" -e "console.log(1)"; ${connect.replaceAll("'", '"')}', process.execPath], { encoding: "utf8" });
	console.log(again.stdout + "end");
});`,
		);
		const probe = spawnSync(
			"/usr/bin/sandbox-exec",
			[
				"-p",
				forkSandboxProfile({
					read: [],
					write: [worker],
					run: [],
					interpreter: {
						command: process.execPath,
						folder: dirname(process.execPath),
					},
					port,
				}),
				process.execPath,
				join(worker, "client.js"),
			],
			{ cwd: worker, env: { HOME: worker, TMPDIR: worker }, encoding: "utf8" },
		);
		expect(probe.stdout, probe.stderr).toBe("client connects\nend\n");
	},
);

function chatOf(
	profile: "developer" | "full",
	options: Partial<HarnessFactoryOptions> = {},
	f = forkBotFixture({ profile, workspaceId: "home" }),
) {
	const sandbox = forkBotSandbox(f.db, {
		scopeId: "home",
		cwd: "/",
		harness: "claude-acp",
		sessionId: "session",
		terminalId: "terminal",
		...options,
	});
	if (!sandbox) throw new Error("no sandbox");
	const started: Parameters<HarnessAdapter["start"]>[0][] = [];
	const modes: string[] = [];
	const said: AdapterEvent[] = [];
	const dispose = mock(async () => {});
	const adapter = {
		dispose,
		setMode: async (mode: string) => modes.push(mode) > 0,
		async *start(input: Parameters<HarnessAdapter["start"]>[0]) {
			started.push(input);
			yield {
				kind: "session",
				session: {
					harnessSessionId: "native",
					availableModes: [
						{ id: "default", label: "Ask" },
						{ id: "bypassPermissions", label: "Never ask" },
					],
				},
			} satisfies AdapterEvent;
			yield* said;
		},
	} as unknown as HarnessAdapter;
	const open = async (input: object = {}) => {
		const events: AdapterEvent[] = [];
		for await (const event of sandbox.wrap(adapter).start({
			cwd: "/",
			...input,
		} as Parameters<HarnessAdapter["start"]>[0]))
			events.push(event);
		return events;
	};
	return { f, sandbox, adapter, started, modes, said, dispose, open };
}

async function launchedWorker(
	account: NodeJS.ProcessEnv = { ANTHROPIC_API_KEY: "fixture-key" },
) {
	const base = folders("bin", "repo", "work");
	const work = join(base, "work");
	writeFileSync(
		join(base, "bin", "claude"),
		Buffer.from("cffaedfe0c000001", "hex"),
		{ mode: 0o700 },
	);
	const f = forkBotFixture({ profile: "developer" });
	f.db
		.update(projects)
		.set({ repoPath: join(base, "repo") })
		.run();
	f.workspace("work", { worktreePath: work });
	f.db
		.insert(forkBotWork)
		.values({
			id: "work",
			botId: "bot",
			title: "Fix it",
			projectId: "p",
			workspaceId: "work",
			state: "working",
			askedAt: 1,
			createdAt: 1,
			updatedAt: 1,
		})
		.run();
	const chat = chatOf("developer", { scopeId: "work", cwd: work }, f);
	const { sandbox, adapter } = chat;
	const { env } = await sandbox.launch({
		identity: { command: "claude" },
		env: {
			PATH: join(base, "bin"),
			OTHER_KEY: "fixture-other",
			...account,
		},
	} as unknown as AcpLaunch);
	cleanup.push(() => sandbox.wrap(adapter).dispose(), f.dispose);
	return { ...chat, env, work };
}

onMac("a worker starts with its own home and none of the secrets", async () => {
	const { env, f } = await launchedWorker();
	expect(env.HOME).toStartWith(realpathSync(resolveAppHomeDir()));
	expect(env.CLAUDE_CONFIG_DIR).toBe(env.HOME);
	expect(env.GIT_CONFIG_GLOBAL).toBe("/dev/null");
	expect(JSON.stringify(env)).not.toContain("fixture-");
	expect(forkIsBotWorktree(f.db, "work")).toBe(true);
});

onMac(
	"a worker cannot change what other programs run by themselves",
	async () => {
		const script = `for path in .github/ci.yml .new/file node_modules/tool .mcp.json opencode.json; do
	mkdir -p "$(dirname "$path")"
	echo x > "$path" && echo "$path"
done
mkdir -p src/.storybook && echo x > src/.storybook/main.ts && echo x > .gitignore && echo rest
ln -s src .link && echo .link
mv src .moved && echo .moved`;
		const { env, work } = await launchedWorker();
		const probe = shell(work, script, String(env.PARADEV_BOT_SANDBOX));
		expect(probe.stdout, probe.stderr).toBe("rest\n");
		const home = join(folders("home"), "home");
		const free = { read: [], write: [home], run: [], port: 12345 };
		expect(
			shell(home, script, forkSandboxProfile(free)).stdout.split("\n"),
		).toHaveLength(9);
	},
);

onMac("a chat whose token ended says it, and its client stops", async () => {
	const account = join(folders(".claude-paradev-work"), ".claude-paradev-work");
	const token = join(account, ".paradev-setup-token");
	writeFileSync(token, "fixture-token");
	const chat = await launchedWorker({ CLAUDE_CONFIG_DIR: account });
	rmSync(token);
	await fetch(`${chat.env.ANTHROPIC_BASE_URL}/v1/messages`, { method: "POST" });
	const error = { message: "Authentication required", kind: "auth" as const };
	chat.said.push(
		{
			kind: "turn",
			turn: { id: "1", status: "failed", startedAtMs: 1, error },
		},
		{ kind: "session", session: { status: "idle" } },
	);
	expect((await chat.open()).slice(1)).toMatchObject([
		{
			turn: {
				error: {
					...FORK_BLOCKED_TURN,
					message: expect.stringContaining("is gone"),
					kind: "unknown",
				},
			},
		},
		{ session: { status: "dead" } },
	]);
	expect(chat.dispose).toHaveBeenCalledTimes(1);
});

test("an account that is not authorized is not told to sign in from a terminal", async () => {
	const { f, said, open } = chatOf("developer");
	cleanup.push(f.dispose);
	const notice = {
		id: "notice",
		kind: "notice" as const,
		noticeKind: "error" as const,
		startedAtMs: 1,
	};
	const text =
		"Authorize the account.. Sign in to the agent in a terminal, then reopen this chat.";
	said.push({ kind: "item", turnId: "1", item: { ...notice, text } });
	expect((await open())[1]).toMatchObject({
		item: { text: "Authorize the account." },
	});
});

test("a protected chat gets none of the user's servers and folders, and has one mode", async () => {
	const { f, sandbox, adapter, started, modes, open } = chatOf("developer");
	cleanup.push(f.dispose);
	const [event] = await open({
		modeId: "default",
		mcpServers: [{ name: "mail" }],
		additionalDirectories: ["/private"],
	});
	expect(started).toEqual([{ cwd: "/", modeId: "bypassPermissions" }]);
	expect(event).toMatchObject({
		session: { availableModes: [{ id: "bypassPermissions" }] },
	});
	expect(await adapter.setMode("default")).toBe(false);
	expect(modes).toEqual([]);
	expect(sandbox.options.terminalId).toBeUndefined();
	const claude = ACP_HARNESSES["claude-acp"] as AcpHarness;
	expect(sandbox.entry(claude)).toMatchObject({
		startModeId: "bypassPermissions",
		replanFromModeId: undefined,
	});
	const full = chatOf("full");
	cleanup.push(full.f.dispose);
	expect(full.sandbox.protected).toBe(false);
	expect(full.sandbox.options.terminalId).toBe("terminal");
	expect(full.sandbox.entry(claude)).toBe(claude);
});

test("a stopped bot opens none of its chats", async () => {
	const { f, sandbox } = chatOf("developer");
	cleanup.push(f.dispose);
	f.db.update(forkBots).set({ stopped: true }).run();
	await expect(sandbox.launch({} as AcpLaunch)).rejects.toThrow(
		"This bot is stopped",
	);
});

test("every state of a protected chat says that it is one", async () => {
	const { f, sandbox, adapter } = chatOf("developer");
	cleanup.push(f.dispose);
	const runtime = createTestRuntime({
		harnesses: new Map([["claude-acp", () => sandbox.wrap(adapter)]]),
	});
	cleanup.push(() => runtime.dispose());
	const { sessionId } = runtime.commands.createSession({
		commandId: crypto.randomUUID(),
		scopeId: "home",
		harness: "claude-acp",
		cwd: "/",
	});
	const states = () =>
		journalEnvelopes(runtime, sessionId).flatMap(({ event }) =>
			event.type === "session" ? [event.session] : [],
		);
	await waitFor(() => states().some((state) => state.harnessSessionId));
	expect(states()[0]?.status).toBe("starting");
	expect(states().every(forkIsGuardedChat)).toBe(true);
});

test("only the Codex chats of bots report the failures of the provider with a type", () => {
	const { f, adapter } = chatOf("full");
	cleanup.push(f.dispose);
	f.workspace("other", { projectId: "p" });
	const reports = (harness: string, scopeId: string) => {
		let typed: boolean | undefined;
		const factory = acpHarnessFactory(
			harness,
			f.db,
			async () => null,
			undefined,
			undefined,
			(options) => {
				typed = options.forkTypedFailures;
				return adapter;
			},
		);
		factory?.({
			harness,
			scopeId,
			sessionId: "session",
			terminalId: "terminal",
			cwd: "/",
		} as HarnessFactoryOptions);
		return typed;
	};
	expect(reports("codex-acp", "home")).toBe(true);
	expect(reports("claude-acp", "home")).toBe(false);
	expect(reports("codex-acp", "other")).toBe(false);
});

test("a protected chat keeps its account after a restart, until the user picks another", async () => {
	const { f } = chatOf("developer");
	cleanup.push(f.dispose);
	const resume = { harnessSessionId: "native", quiet: true };
	const accountOf = async (options: Partial<HarnessFactoryOptions>) => {
		const { sandbox, open } = chatOf("developer", options, f);
		await open();
		return sandbox.options.accountSelection;
	};
	expect(await accountOf({ accountSelection: "/first" })).toBe("/first");
	expect(await accountOf({ resume })).toBe("/first");
	expect(await accountOf({ resume, accountSelection: "/second" })).toBe(
		"/second",
	);
	expect(await accountOf({ resume })).toBe("/second");
	expect(await accountOf({})).toBeUndefined();
});

test("a protected chat refuses an account that it cannot use before it closes", async () => {
	const { f } = chatOf("developer");
	cleanup.push(f.dispose);
	f.workspace("other", { projectId: "p" });
	const browserLogin = folders();
	const check = (workspaceId: string) =>
		forkAssertBotAccount(f.db, workspaceId, "claude", browserLogin);
	await expect(check("home")).rejects.toThrow("signed out");
	await check("other");
	const limited = (scopeId: string, key?: string) =>
		forkChatLogins(
			{
				db: f.db,
				runtime: {
					chat: () => ({
						live: {
							get: () => ({ scopeId, state: { harness: "claude-acp" } }),
						},
					}),
				},
			} as unknown as HostServiceContext,
			{ sessionId: "limited", key },
			async () => [],
		);
	const key = `local:${browserLogin}`;
	await expect(limited("home", key)).rejects.toThrow("signed out");
	expect(await limited("home")).toEqual([]);
	expect(await limited("other", key)).toEqual([]);
});

test("the history of a protected chat stays in its home when the account changes", async () => {
	const { f } = chatOf("developer");
	cleanup.push(f.dispose);
	f.workspace("other", { projectId: "p" });
	const move = (workspaceId: string) =>
		forkMoveWorkspaceChat(f.db, workspaceId, {
			agent: "claude",
			sessionId: crypto.randomUUID(),
			current: [],
			target: join(tmpdir(), "no-such-account"),
		});
	expect(await move("home")).toEqual({ moved: false });
	expect(await move("other")).toEqual({ moved: false, empty: true });
});
