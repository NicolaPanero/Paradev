import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isDurableEnvelope, type SessionState } from "@superset/chat/protocol";
import {
	createChatCallerFactory,
	createChatRouter,
	createChatRuntime,
	FakeHarness,
} from "@superset/chat-runtime";
import { createBunChatDb } from "@superset/chat-runtime/testing";
import { drizzle } from "drizzle-orm/bun-sqlite";
import type { HostDb } from "../db";
import { ensureForkTables } from "../db/fork-tables";
import { forkQuotaRecoveryHarness } from "./forkQuotaRecoveryHarness";
import { readRecovery, writeRecovery } from "./forkQuotaRecoveryStore";
import { forkRecoverChatAccount } from "./forkRecoverChatAccount";
import { withForkEmptyResume } from "./withForkEmptyResume";

test.each([
	"codex",
	"claude",
] as const)("a restored %s chat resumes its original conversation on the selected account", async (agent) => {
	const home = mkdtempSync(join(tmpdir(), "paradev-account-recovery-"));
	const nativeSessionId = randomUUID();
	const oldProfile = `/previous-machine/.${agent}-work`;
	const source = join(home, `.${agent}.before-paradev-restore-${randomUUID()}`);
	const target = join(home, `.${agent}-connected`);
	const transcriptPath =
		agent === "codex"
			? join("sessions", `rollout-2026-11-30T09-00-00-${nativeSessionId}.jsonl`)
			: join("projects", "workspace", `${nativeSessionId}.jsonl`);
	const transcript = JSON.stringify({
		type: "session_meta",
		payload: { id: nativeSessionId },
	});
	const hostDb = new Database(":memory:");
	ensureForkTables(hostDb);
	const db = drizzle(hostDb) as unknown as HostDb;
	const workspaceId = randomUUID();
	const terminalId = randomUUID();
	const harness = `${agent}-acp`;
	const validations: string[] = [];
	const stopped = Promise.withResolvers<void>();
	const switched = Promise.withResolvers<SessionState>();
	const runtime = createChatRuntime({
		dataDir: join(home, "runtime"),
		openDatabase: createBunChatDb,
		harnesses: new Map([
			[
				harness,
				withForkEmptyResume(
					(launch) =>
						forkQuotaRecoveryHarness(
							db,
							harness,
							launch,
							(selection, _capture, usable) => {
								const adapter = new FakeHarness({
									turns: [],
									start: [
										{
											kind: "session",
											session: {
												status: launch.forkAccountRecovery ? "idle" : "dead",
												harnessSessionId: nativeSessionId,
												modeId: "test-mode",
											},
										},
									],
								});
								const start = adapter.start.bind(adapter);
								adapter.start = async function* (input) {
									if (launch.forkAccountRecovery) {
										expect(selection).toBe(target);
										expect(input.strictResume).toBe(true);
										expect(await usable?.()).toBe(target);
										expect(
											readRecovery(db, workspaceId, terminalId)
												?.accountSelection,
										).toBe(oldProfile);
										expect(
											await Bun.file(join(target, transcriptPath)).text(),
										).toBe(transcript);
									}
									yield* start(input);
								};
								return adapter;
							},
							(request) =>
								forkRecoverChatAccount(request, {
									home: () => home,
									codexHome: () => join(home, ".codex"),
									profiles: () => [oldProfile, target],
									validate: async (_agent, selection) => {
										validations.push(selection);
									},
								}),
						),
					() => false,
				),
			],
		]),
		observer: {
			started() {},
			stopped() {},
			published(envelope, session) {
				if (!isDurableEnvelope(envelope) || envelope.event.type !== "session")
					return;
				const { event } = envelope;
				if (session.launchOptions?.accountSelection === oldProfile) {
					if (event.session.status === "dead") stopped.resolve();
				} else if (
					event.session.status === "idle" ||
					event.session.status === "dead"
				) {
					switched.resolve(event.session);
				}
			},
		},
	});
	try {
		mkdirSync(dirname(join(source, transcriptPath)), { recursive: true });
		mkdirSync(target);
		writeFileSync(join(source, transcriptPath), transcript);
		writeFileSync(join(target, "auth.json"), "target credentials");
		writeRecovery(db, workspaceId, terminalId, {
			switchAccounts: true,
			hasSelection: true,
			nativeSessionId,
			accountSelection: oldProfile,
		});
		const chat = createChatCallerFactory(
			createChatRouter(runtime, { resolveCwd: () => home }),
		)({});
		const input = { workspaceId, terminalId, harness, strictResume: true };
		const original = await chat.createSession({
			...input,
			commandId: randomUUID(),
			accountSelection: oldProfile,
			resume: { harnessSessionId: nativeSessionId },
		});
		await stopped.promise;
		await chat.closeSession({ sessionId: original.sessionId });
		const resumed = await chat.createSession({
			...input,
			commandId: randomUUID(),
			accountSelection: target,
			forkAccountRecovery: { sourceSelection: oldProfile },
			resume: {
				harnessSessionId: nativeSessionId,
				replacesSessionId: original.sessionId,
			},
		});
		expect(await switched.promise).toMatchObject({
			status: "idle",
			harnessSessionId: nativeSessionId,
			modeId: "test-mode",
		});
		expect((await chat.getSession({ sessionId: resumed.sessionId })).live).toBe(
			true,
		);
		expect(validations).toEqual([target]);
		expect(readRecovery(db, workspaceId, terminalId)).toMatchObject({
			switchAccounts: true,
			nativeSessionId,
			accountSelection: target,
		});
		expect(await Bun.file(join(source, transcriptPath)).text()).toBe(
			transcript,
		);
		expect(await Bun.file(join(target, "auth.json")).text()).toBe(
			"target credentials",
		);
	} finally {
		await runtime.dispose();
		hostDb.close();
		rmSync(home, { recursive: true, force: true });
	}
});
