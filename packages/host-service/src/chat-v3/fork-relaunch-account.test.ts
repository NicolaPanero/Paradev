import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createChatRuntime, FakeHarness } from "@superset/chat-runtime";
import { createBunChatDb } from "@superset/chat-runtime/testing";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import type { HostDb } from "../db";
import { ensureForkTables } from "../db/fork-tables";
import type { UsageAccount } from "../trpc/router/usage/types";
import { chatAccountKey } from "./forkChatKeepsAccount";
import { forkQuotaRecoveryHarness } from "./forkQuotaRecoveryHarness";
import { readRecovery } from "./forkQuotaRecoveryStore";
import {
	forkMoveToRelaunchAccount,
	forkPinnedTarget,
	forkSwitchableLogins,
	withForkRelaunchAccount,
} from "./forkRelaunchAccount";

function limitedChat() {
	const home = mkdtempSync(join(tmpdir(), "paradev-relaunch-"));
	const hostDb = new Database(":memory:");
	ensureForkTables(hostDb);
	const db = drizzle(hostDb) as unknown as HostDb;
	const nativeSessionId = randomUUID();
	const workspaceId = randomUUID();
	const terminalId = randomUUID();
	const launches: (string | null | undefined)[] = [];
	const moves: Record<string, unknown>[] = [];
	const runtime = createChatRuntime({
		dataDir: join(home, "runtime"),
		openDatabase: createBunChatDb,
		harnesses: new Map([
			[
				"claude-acp",
				(requested) =>
					forkQuotaRecoveryHarness(
						db,
						"claude-acp",
						withForkRelaunchAccount(requested),
						(selection, _captured, usable) => {
							const limited = {
								kind: "session" as const,
								session: {
									status: "idle" as const,
									harnessSessionId: nativeSessionId,
									usageLimit: { hitAtMs: launches.length + 1 },
								},
							};
							const turn = (status: "running" | "completed") => ({
								kind: "turn" as const,
								turn: { id: randomUUID(), status, startedAtMs: 1 },
							});
							const adapter = new FakeHarness({
								start: [limited],
								turns: [[turn("running"), turn("completed"), limited]],
							});
							const start = adapter.start.bind(adapter);
							adapter.start = async function* (input) {
								launches.push(
									requested.relaunchAccountKey ? await usable?.() : selection,
								);
								yield* start(input);
							};
							return adapter;
						},
						undefined,
						async ({ db: _db, ...request }) => {
							moves.push(request);
							return request.to;
						},
					),
			],
		]),
	});
	const open = (resume: boolean) =>
		runtime.commands.createSession({
			commandId: randomUUID(),
			scopeId: workspaceId,
			harness: "claude-acp",
			cwd: home,
			terminalId,
			...(resume ? { resume: { harnessSessionId: nativeSessionId } } : {}),
		}).sessionId;
	return {
		db,
		moves,
		launches,
		workspaceId,
		nativeSessionId,
		runtime,
		async start() {
			const sessionId = open(false);
			await runtime.live.require(sessionId).whenStarted();
			return sessionId;
		},
		async relaunch(sessionId: string, key: string) {
			expect(await runtime.commands.relaunchSession(sessionId, key)).toBe(true);
			const next = runtime.live.require(sessionId);
			expect(await next.whenStarted()).toBe(true);
			while (next.busy) await new Promise((done) => setImmediate(done));
		},
		async reopen(sessionId: string) {
			await runtime.commands.closeSession({ sessionId });
			await runtime.live.require(open(true)).whenStarted();
		},
		saved: () => ({
			terminal: readRecovery(db, workspaceId, terminalId),
			conversation: readRecovery(
				db,
				workspaceId,
				chatAccountKey("claude", nativeSessionId),
			),
		}),
		async [Symbol.asyncDispose]() {
			await runtime.dispose();
			hostDb.close();
			rmSync(home, { recursive: true, force: true });
		},
	};
}

test("a chat moved to another login stays on it when it opens again", async () => {
	await using chat = limitedChat();
	const sessionId = await chat.start();
	await chat.relaunch(sessionId, "local:/profiles/work");
	expect(chat.moves).toEqual([
		{
			workspaceId: chat.workspaceId,
			agent: "claude",
			sessionId: chat.nativeSessionId,
			from: undefined,
			to: "/profiles/work",
		},
	]);
	await chat.reopen(sessionId);
	expect(chat.launches).toEqual([
		undefined,
		"/profiles/work",
		"/profiles/work",
	]);
});

test("a chat can move from a login to the system login and then to the router", async () => {
	await using chat = limitedChat();
	const sessionId = await chat.start();
	await chat.relaunch(sessionId, "local:/profiles/work");
	await chat.relaunch(sessionId, "local:");
	expect(chat.moves.at(-1)).toMatchObject({ from: "/profiles/work", to: null });
	expect(chat.saved()).toMatchObject({
		terminal: { hasSelection: true, accountSelection: null },
		conversation: { hasSelection: true, accountSelection: null },
	});
	await chat.relaunch(sessionId, "router:account");
	expect(chat.moves.at(-1)).toMatchObject({ from: null, to: undefined });
	expect(chat.saved()).toMatchObject({
		terminal: { hasSelection: false, accountSelection: null },
		conversation: { hasSelection: false, accountSelection: null },
	});
	await chat.reopen(sessionId);
	expect(chat.launches.slice(1)).toEqual([
		"/profiles/work",
		null,
		undefined,
		undefined,
	]);
});

test("the conversation moves only to a login that works", async () => {
	const moved: (string | null | undefined)[] = [];
	const hostDb = new Database(":memory:");
	const db = drizzle(hostDb);
	migrate(db, {
		migrationsFolder: resolve(import.meta.dir, "../../drizzle"),
	});
	const request = {
		db: db as unknown as HostDb,
		workspaceId: "workspace",
		agent: "claude" as const,
		sessionId: "native",
		from: "/profiles/old",
	};
	const deps = {
		validate: async (_agent: string, selection: string) => {
			if (selection === "/profiles/expired") throw new Error("signed out");
		},
		move: async (
			_db: HostDb,
			_workspaceId: string,
			chat: { target: string | null | undefined },
		) => {
			moved.push(chat.target);
			return { moved: true };
		},
	} as unknown as Parameters<typeof forkMoveToRelaunchAccount>[1];
	await expect(
		forkMoveToRelaunchAccount({ ...request, to: "/profiles/expired" }, deps),
	).rejects.toThrow("signed out");
	expect(moved).toEqual([]);
	await forkMoveToRelaunchAccount({ ...request, to: "/profiles/new" }, deps);
	await forkMoveToRelaunchAccount({ ...request, to: null }, deps);
	expect(moved).toEqual(["/profiles/new", null]);
	hostDb.close();
});

test("a pinned chat reports its own login, not the default one", async () => {
	const claude = { CLAUDE_CONFIG_DIR: "/profiles/work" };
	expect(forkPinnedTarget("claude", claude)).toBeUndefined();
	expect(
		await forkPinnedTarget("claude", {
			...claude,
			SUPERSET_PINNED_ACCOUNT_ENV: "CLAUDE_CONFIG_DIR",
		}),
	).toEqual({ kind: "local", selection: "/profiles/work" });
	const codex = (home: string) =>
		forkPinnedTarget("codex", {
			CODEX_HOME: home,
			SUPERSET_PINNED_ACCOUNT_ENV: "CODEX_HOME",
		});
	expect(await codex("/profiles/codex")).toEqual({
		kind: "local",
		selection: "/profiles/codex",
	});
	expect(await codex(join(homedir(), ".codex"))).toEqual({
		kind: "local",
		selection: null,
	});
});

test("the system login is offered only when no account has its own profile", () => {
	const login = (
		agent: "claude" | "codex",
		selection: string | null,
		status = "ok",
	) =>
		({
			agent,
			selection,
			status,
			credentialKind: "subscription",
		}) as UsageAccount;
	const offered = (...accounts: UsageAccount[]) =>
		forkSwitchableLogins(accounts).map(({ agent, selection }) => [
			agent,
			selection,
		]);
	expect(
		offered(
			login("claude", null),
			login("claude", "/profiles/work"),
			login("codex", null),
		),
	).toEqual([
		["claude", "/profiles/work"],
		["codex", null],
	]);
	expect(
		offered(
			login("claude", null),
			login("claude", "/profiles/old", "signed_out"),
		),
	).toEqual([
		["claude", null],
		["claude", "/profiles/old"],
	]);
});
