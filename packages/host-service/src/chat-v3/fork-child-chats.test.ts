import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
	FakeHarness,
	type HarnessFactoryOptions,
} from "@superset/chat-runtime";
import { createTestRuntime, waitFor } from "@superset/chat-runtime/testing";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import type { HostDb } from "../db";
import { ensureForkTables } from "../db/fork-tables";
import * as schema from "../db/schema";
import { TerminalAgentStore } from "../terminal-agents";
import { sessionsRouter } from "../trpc/router/sessions/sessions";
import type { HostServiceContext } from "../types";
import { forkQuotaRecoveryHarness } from "./forkQuotaRecoveryHarness";

test("parallel Claude and Codex chats resume on their original profiles and accept follow-ups", async () => {
	const sqlite = new Database(":memory:");
	const db = drizzle(sqlite, { schema }) as unknown as HostDb;
	migrate(db as never, {
		migrationsFolder: resolve(import.meta.dir, "../../drizzle"),
	});
	ensureForkTables(sqlite);
	const workspaceId = randomUUID();
	db.insert(schema.projects).values({ id: "project", repoPath: "/repo" }).run();
	db.insert(schema.workspaces)
		.values({
			id: workspaceId,
			projectId: "project",
			worktreePath: "/repo",
			branch: "main",
			name: "fixture",
		})
		.run();
	const agents = ["claude", "codex"] as const;
	const launches = new Map<string, (string | null | undefined)[]>();
	const runtime = createTestRuntime({
		harnesses: new Map(
			agents.map((agent, index) => {
				const harness = `${agent}-acp`;
				db.insert(schema.hostAgentConfigs)
					.values({
						id: `${agent}-config`,
						presetId: agent,
						command: agent,
						promptTransport: "argv",
						label: agent,
						displayOrder: index,
					})
					.run();
				return [
					harness,
					(options: HarnessFactoryOptions) =>
						forkQuotaRecoveryHarness(
							db,
							harness,
							options,
							(selection, capture) => {
								expect(options.agentConfigId).toBe(`${agent}-config`);
								launches.set(agent, [
									...(launches.get(agent) ?? []),
									selection,
								]);
								capture({
									agent,
									selection: `/profiles/${agent}`,
									credentialKind: "subscription",
									identity: agent,
								});
								const id = randomUUID();
								return new FakeHarness({
									start: [
										{
											kind: "session",
											session: {
												status: "idle",
												harnessSessionId: `native-${agent}`,
											},
										},
									],
									turns: [
										[
											{
												kind: "turn",
												turn: { id, status: "running", startedAtMs: 1 },
											},
											{
												kind: "turn",
												turn: {
													id,
													status: "completed",
													startedAtMs: 1,
													completedAtMs: 2,
												},
											},
											{ kind: "session", session: { status: "idle" } },
										],
									],
								});
							},
						),
				] as const;
			}),
		),
	});
	const caller = sessionsRouter.createCaller({
		db,
		runtime: { chat: () => runtime },
		terminalAgentStore: new TerminalAgentStore(),
		isAuthenticated: true,
	} as unknown as HostServiceContext);
	try {
		const chats = await Promise.all(
			agents.map((agent) =>
				caller.create({ workspaceId, agent, prompt: `Review ${agent}` }),
			),
		);
		expect(new Set(chats.map((chat) => chat.sessionId)).size).toBe(2);
		for (const [index, chat] of chats.entries()) {
			expect(chat.kind).toBe("chat");
			const input = { workspaceId, sessionId: chat.sessionId };

			await waitFor(
				() => runtime.sessions.get(chat.sessionId)?.status === "idle",
			);
			await caller.close(input);
			const resumed = await caller.resume(input);
			expect(resumed.sessionId).toBe(chat.sessionId);
			expect(resumed.terminalId).not.toBe(chat.terminalId);
			const agent = agents[index];
			if (!agent) throw Error("Unexpected chat");
			expect(launches.get(agent)).toEqual([undefined, `/profiles/${agent}`]);
			await caller.send({ ...input, prompt: `Continue ${agent}` });
			await waitFor(
				() => runtime.sessions.get(chat.sessionId)?.status === "idle",
			);
			const history = JSON.stringify(await caller.read(input));
			expect(history).toContain(`Review ${agent}`);
			expect(history).toContain(`Continue ${agent}`);
		}
	} finally {
		await runtime.dispose();
		sqlite.close();
	}
});

test("a chat reopens on the pay-per-use account that was chosen for it", async () => {
	const sqlite = new Database(":memory:");
	ensureForkTables(sqlite);
	const db = drizzle(sqlite) as unknown as HostDb;
	const launches: (string | null | undefined)[] = [];
	const runtime = createTestRuntime({
		harnesses: new Map([
			[
				"codex-acp",
				(options: HarnessFactoryOptions) =>
					forkQuotaRecoveryHarness(
						db,
						"codex-acp",
						options,
						(selection, capture) => {
							launches.push(selection);
							capture({
								agent: "codex",
								selection: null,
								credentialKind: "api_key",
								identity: "codex",
							});
							return new FakeHarness({
								start: [
									{
										kind: "session",
										session: { status: "idle", harnessSessionId: "native" },
									},
								],
								turns: [],
							});
						},
					),
			],
		]),
	});
	const open = async (chat: object) => {
		const { sessionId } = runtime.commands.createSession({
			commandId: randomUUID(),
			scopeId: "workspace",
			harness: "codex-acp",
			cwd: "/repo",
			terminalId: randomUUID(),
			...chat,
		});
		await runtime.live.require(sessionId).whenStarted();
		await runtime.commands.closeSession({ sessionId });
	};
	try {
		await open({ accountSelection: "/profiles/api" });
		await open({ resume: { harnessSessionId: "native" } });
		expect(launches).toEqual(["/profiles/api", "/profiles/api"]);
	} finally {
		await runtime.dispose();
		sqlite.close();
	}
});
