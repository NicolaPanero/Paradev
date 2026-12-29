import { expect, test } from "bun:test";
import type { UserContent } from "@superset/chat/protocol";
import type {
	AdapterEvent,
	HarnessAdapter,
	HarnessStartOptions,
} from "@superset/chat-runtime";
import { createAcpAdapter, EventQueue } from "@superset/chat-runtime";
import type { SessionAccount } from "../trpc/router/usage/session-account/session-account";
import type { UsageAccount } from "../trpc/router/usage/types";
import {
	ForkQuotaRecoveryAdapter,
	type RecoveryDependencies,
} from "./forkQuotaRecoveryAdapter";
import {
	isAccountQuotaFailure,
	isClaudeQuotaFailure,
	isClaudeQuotaMessage,
	suggestedRecoveryAccount,
} from "./forkQuotaRecoveryPolicy";
import type {
	RecoverySettings,
	RecoveryStatus,
} from "./forkQuotaRecoveryStore";
import { forkRecoveryQuota } from "./forkRecoveryQuota";

const NOW = 1_800_000_000_000;
function quota(
	selection: string | null,
	used: number,
	patch: Partial<UsageAccount> = {},
): UsageAccount {
	return {
		agent: "claude",
		selection,
		credentialKind: "subscription",
		accountKey: selection ?? "standard",
		sourceLabel: selection ?? "standard",
		email: `${selection ?? "standard"}@example.test`,
		plan: "max",
		status: "ok",
		statusDetail: null,
		windows: [
			{
				id: "five_hour",
				label: "Session",
				usedPercent: used,
				resetsAt: new Date(NOW + 300_000),
			},
		],
		creditsBalance: null,
		extraUsage: null,
		isDefault: false,
		fetchedAt: new Date(NOW),
		...patch,
	};
}
class Worker implements HarnessAdapter {
	queue = new EventQueue();
	starts: HarnessStartOptions[] = [];
	prompts: UserContent[][] = [];
	disposed = false;
	start(options: HarnessStartOptions) {
		this.starts.push(options);
		if (options.resume)
			this.queue.push({
				kind: "item",
				turnId: "replay",
				item: {
					id: "old",
					kind: "agent_message",
					text: "old history",
					startedAtMs: NOW,
				},
			});
		this.queue.push({
			kind: "session",
			session: {
				status: "idle",
				harnessSessionId: "native-id",
				modelId: options.modelId,
			},
		});
		return this.queue.iterable();
	}
	prompt(content: UserContent[]) {
		this.prompts.push(content);
		this.queue.push({
			kind: "turn",
			turn: {
				id: `turn-${this.prompts.length}`,
				status: "running",
				startedAtMs: NOW,
			},
		});
	}
	fail(
		message = "Internal error: You've hit your limit · resets 5pm",
		providerCode?: string,
	) {
		this.queue.push({
			kind: "turn",
			turn: {
				id: "turn-1",
				status: "failed",
				error: { message, ...(providerCode ? { providerCode } : {}) },
				startedAtMs: NOW,
				completedAtMs: NOW + 1,
			},
		});
		this.queue.push({ kind: "session", session: { status: "idle" } });
	}
	say(text: string) {
		this.queue.push({
			kind: "item",
			turnId: "turn-1",
			item: {
				id: `message-${text.length}`,
				kind: "agent_message",
				text,
				startedAtMs: NOW,
			},
		});
	}
	finish() {
		this.queue.push({
			kind: "turn",
			turn: {
				id: "turn-1",
				status: "completed",
				startedAtMs: NOW,
				completedAtMs: NOW + 2,
			},
		});
		this.queue.push({ kind: "session", session: { status: "idle" } });
	}
	cancelTurn() {}
	respondToApproval() {}
	setMode() {
		return Promise.resolve(true);
	}
	async dispose() {
		this.disposed = true;
		this.queue.close();
	}
}
async function until(predicate: () => boolean) {
	for (let i = 0; i < 200; i++) {
		if (predicate()) return;
		await Promise.resolve();
	}
	throw new Error("condition not reached");
}
function fixture(
	prefs: RecoverySettings = { switchAccounts: true, resumeAtReset: false },
	extra: Partial<RecoveryDependencies> = {},
) {
	const workers: Worker[] = [],
		events: AdapterEvent[] = [],
		statuses: RecoveryStatus[] = [],
		moves: (string | null)[] = [],
		selected: (string | null)[] = [];
	let account: SessionAccount = {
		agent: extra.agent ?? "claude",
		selection: null,
		credentialKind: "subscription",
		identity: "identity",
		email: "standard@example.test",
	};
	const adapter = new ForkQuotaRecoveryAdapter(
		{
			create: (selection) => {
				account = {
					...account,
					selection: selection ?? null,
					email: `${selection ?? "standard"}@example.test`,
				};
				const worker = new Worker();
				workers.push(worker);
				return worker;
			},
			settings: () => prefs,
			account: () => account,
			quota: async () =>
				[quota(null, 100), quota("/a", 80), quota("/b", 15)].map((row) => ({
					...row,
					agent: extra.agent ?? "claude",
				})),
			move: async (_id, target) => {
				moves.push(target);
			},
			selected: (target) => selected.push(target),
			status: (status) => statuses.push(status),
			now: () => NOW,
			...extra,
		},
		null,
	);
	const stream = adapter.start({
		cwd: "/tmp/repo",
		modelId: "sonnet",
		modeId: "plan",
	});
	const pump = (async () => {
		for await (const event of stream) events.push(event);
	})();
	return {
		adapter,
		workers,
		events,
		statuses,
		moves,
		selected,
		prefs,
		worker: (index: number) => {
			const worker = workers[index];
			if (!worker) throw new Error("missing worker");
			return worker;
		},
		close: async () => {
			await adapter.dispose();
			await pump;
		},
	};
}
test("quota failure classification rejects transport, login, 429 and model prose", () => {
	expect(isClaudeQuotaFailure("session/prompt: You've hit your limit")).toBe(
		true,
	);
	for (const message of [
		"session/prompt: HTTP 429 rate_limit_error",
		"Please run /login",
		"Example: You've hit your limit",
		"connection lost",
		"context window full",
	])
		expect(isClaudeQuotaFailure(message)).toBe(false);
});
test.each([
	false,
	true,
])("official ACP runtime preserves Claude quota failures (structured refusal: %s)", async (structured) => {
	const events: AdapterEvent[] = [];
	const adapter = createAcpAdapter({
		command: "fake-claude-acp",
		createTransport: (_options, handlers) => ({
			close: async () => undefined,
			send: (line) => {
				const frame = JSON.parse(line) as { id?: number; method?: string };
				if (frame.id === undefined || !frame.method) return;
				if (structured && frame.method === "session/prompt")
					queueMicrotask(() =>
						handlers.onLine(
							JSON.stringify({
								jsonrpc: "2.0",
								method: "session/update",
								params: {
									sessionId: "native-id",
									update: {
										sessionUpdate: "usage_update",
										used: 100,
										size: 1000,
										_meta: {
											"_claude/rateLimit": {
												status: "rejected",
												rateLimitType: "five_hour",
											},
										},
									},
								},
							}),
						),
					);
				queueMicrotask(() =>
					handlers.onLine(
						JSON.stringify({
							jsonrpc: "2.0",
							id: frame.id,
							...(frame.method === "session/prompt"
								? {
										error: {
											code: -32603,
											message: structured
												? "error_during_execution"
												: "Internal error: You've hit your limit · resets 5pm",
										},
									}
								: {
										result:
											frame.method === "initialize"
												? { protocolVersion: 1, agentCapabilities: {} }
												: frame.method === "session/new"
													? { sessionId: "native-id" }
													: null,
									}),
						}),
					),
				);
			},
		}),
	});
	const pump = (async () => {
		for await (const e of adapter.start({ cwd: "/tmp" })) events.push(e);
	})();
	try {
		await until(() =>
			events.some((e) => e.kind === "session" && e.session.status === "idle"),
		);
		adapter.prompt([{ type: "text", text: "test" }]);
		await until(() =>
			events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		const failure = events.find(
			(e) => e.kind === "turn" && e.turn.status === "failed",
		);
		expect(failure?.kind === "turn" && failure.turn.error?.message).toBe(
			structured
				? "error_during_execution"
				: "Internal error: You've hit your limit · resets 5pm",
		);
		expect(
			failure?.kind === "turn" &&
				isAccountQuotaFailure("claude", failure.turn.error),
		).toBe(true);
	} finally {
		await adapter.dispose();
		await pump;
	}
});
test("suggested account excludes API, stale, duplicate logins, model exhaustion and blocked profiles", () => {
	const rows = [
		quota(null, 100),
		quota("/a", 10, { email: "standard@example.test" }),
		quota("/api", 0, { credentialKind: "api_key" }),
		quota("/old", 0, { fetchedAt: new Date(NOW - 360_000) }),
		quota("/sonnet", 1, {
			windows: [
				{ id: "five_hour", label: "Session", usedPercent: 1, resetsAt: null },
				{
					id: "seven_day_sonnet",
					label: "Sonnet",
					usedPercent: 100,
					resetsAt: null,
				},
			],
		}),
		quota("/blocked", 5),
		quota("/ok", 35),
	];
	expect(
		suggestedRecoveryAccount(
			rows,
			null,
			"sonnet",
			new Map([["/blocked", NOW + 1]]),
			NOW,
		)?.selection,
	).toBe("/ok");
});
test("switches once to the best verified quota, resumes strictly and preserves turn, model and history", async () => {
	const f = fixture();
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "original task" }]);
		await until(() => f.events.some((e) => e.kind === "turn"));
		f.worker(0).fail();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(f.moves).toEqual(["/b"]);
		expect(f.selected).toEqual(["/b"]);
		expect(
			f.events
				.filter(
					(e) =>
						e.kind === "session" && e.session.backgroundTasks !== undefined,
				)
				.at(-1),
		).toMatchObject({ session: { backgroundTasks: [] } });
		expect(f.worker(1).starts[0]).toMatchObject({
			resume: { harnessSessionId: "native-id" },
			strictResume: true,
			modelId: "sonnet",
			modeId: "plan",
		});
		expect(f.worker(1).prompts[0]).not.toEqual([
			{ type: "text", text: "original task" },
		]);
		expect(f.events.some((e) => e.kind === "item" && e.item.id === "old")).toBe(
			false,
		);
		expect(
			f.events
				.filter((e) => e.kind === "turn")
				.every((e) => e.kind === "turn" && e.turn.id === "turn-1"),
		).toBe(true);
		f.worker(1).finish();
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "completed"),
		);
	} finally {
		await f.close();
	}
});
test("a limit notice that ends a completed Claude turn switches accounts", async () => {
	const f = fixture();
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "original task" }]);
		await until(() => f.events.some((e) => e.kind === "turn"));
		f.worker(0).say(
			"You've hit your session limit · resets 11:10pm (Europe/Rome)",
		);
		f.worker(0).finish();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(f.moves).toEqual(["/b"]);
		expect(f.worker(1).starts[0]).toMatchObject({
			resume: { harnessSessionId: "native-id" },
			strictResume: true,
		});
	} finally {
		await f.close();
	}
});

test("enabling account switching after a mid-turn limit notice continues the chat", async () => {
	const f = fixture({ switchAccounts: false, resumeAtReset: false });
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "original task" }]);
		await until(() => f.events.some((e) => e.kind === "turn"));
		f.worker(0).say(
			"You've hit your session limit · resets 11:10pm (Europe/Rome)",
		);
		f.worker(0).finish();
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "completed"),
		);
		f.prefs.switchAccounts = true;
		f.adapter.changed();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(f.moves).toEqual(["/b"]);
	} finally {
		await f.close();
	}
});

test("only a whole limit notice counts as a mid-turn quota failure", () => {
	expect(
		isClaudeQuotaMessage(
			"You've hit your session limit · resets 11:10pm (Europe/Rome)",
		),
	).toBe(true);
	expect(isClaudeQuotaMessage("You've hit your weekly limit")).toBe(true);
	for (const text of [
		"",
		"Example: You've hit your session limit",
		"You've hit your session limit · resets 11pm\n\nHere is the rest of the plan.",
		"I fixed the case where you've hit your limit.",
	])
		expect(isClaudeQuotaMessage(text)).toBe(false);
});

test("no continuation with options off, an API source, or an ordinary rate limit", async () => {
	for (const mode of ["off", "api", "429"]) {
		const f = fixture(
			{ switchAccounts: mode !== "off", resumeAtReset: false },
			mode === "api"
				? {
						account: () => ({
							agent: "claude",
							selection: null,
							credentialKind: "api_key",
							identity: "api-env",
						}),
					}
				: {},
		);
		try {
			await until(() => f.events.length > 0);
			f.adapter.prompt([{ type: "text", text: "task" }]);
			f.worker(0).fail(
				mode === "429"
					? "session/prompt: HTTP 429 rate_limit_error"
					: undefined,
			);
			await until(() =>
				f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
			);
			expect(f.workers).toHaveLength(1);
		} finally {
			await f.close();
		}
	}
});
test("independent reset wait uses new verified quota and respects Retry-After", async () => {
	let time = NOW,
		calls = 0;
	const waits: number[] = [];
	const f = fixture(
		{ switchAccounts: false, resumeAtReset: true },
		{
			now: () => time,
			quota: async () => {
				calls++;
				return [
					quota(null, calls === 1 ? 100 : 10, {
						fetchedAt: new Date(time),
						retryAt: new Date(NOW + 600_000),
						windows: [
							{
								id: "five_hour",
								label: "Session",
								usedPercent: calls === 1 ? 100 : 10,
								resetsAt: new Date(time + 300_000),
							},
						],
					}),
				];
			},
			wait: async (ms) => {
				waits.push(ms);
				time += ms;
			},
		},
	);
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(waits).toEqual([600_000]);
		expect(f.moves).toEqual([]);
		expect(f.selected).toEqual([null]);
	} finally {
		await f.close();
	}
});
test("Stop cancels a pending wait without sending any continuation", async () => {
	const f = fixture(
		{ switchAccounts: false, resumeAtReset: true },
		{
			quota: async () => [quota(null, 100)],
			wait: async (_ms, signal) => {
				await new Promise<void>((resolve) =>
					signal.addEventListener("abort", () => resolve(), { once: true }),
				);
			},
		},
	);
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() => f.statuses.some((s) => s.phase === "waiting"));
		f.adapter.cancelTurn();
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		expect(f.workers).toHaveLength(1);
		expect(f.worker(0).prompts).toHaveLength(1);
	} finally {
		await f.close();
	}
});
test("disabled options stop the wait, and disposal cancels without a late prompt", async () => {
	for (const action of ["disable", "dispose"]) {
		const f = fixture(
			{ switchAccounts: false, resumeAtReset: true },
			{
				quota: async () => [quota(null, 100)],
				wait: async (_ms, signal) => {
					await new Promise<void>((resolve) =>
						signal.addEventListener("abort", () => resolve(), { once: true }),
					);
				},
			},
		);
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() => f.statuses.some((s) => s.phase === "waiting"));
		if (action === "disable") {
			f.prefs.resumeAtReset = false;
			f.adapter.changed();
			await until(() =>
				f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
			);
		}
		await f.close();
		expect(f.workers).toHaveLength(1);
	}
});
test("all exhausted accounts stay put without an opt-in reset wait", async () => {
	const f = fixture(undefined, {
		quota: async () => [quota(null, 100), quota("/a", 100)],
	});
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		expect(f.moves).toEqual([]);
	} finally {
		await f.close();
	}
});

test("failed transcript copy restores the original worker without sending a continuation", async () => {
	const f = fixture(undefined, {
		move: async () => {
			throw new Error("session_not_found");
		},
	});
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(
			() =>
				f.workers.length === 2 &&
				f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		expect(f.selected).toEqual([]);
		expect(f.worker(1).prompts).toEqual([]);
		expect(f.worker(1).starts[0]?.strictResume).toBe(true);
	} finally {
		await f.close();
	}
});
test("repeated quota hits never cycle back through aliases of blocked logins", async () => {
	const f = fixture(undefined, {
		quota: async () => [
			quota(null, 100),
			quota("/a", 80),
			quota("/b", 15),
			quota("/b-alias", 20, {
				email: "/B@example.test",
				fetchedAt: new Date(NOW + 1),
			}),
		],
	});
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() => f.workers[1]?.prompts.length === 1);
		f.worker(1).fail();
		await until(() => f.workers[2]?.prompts.length === 1);
		f.worker(2).fail();
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		expect(f.moves).toEqual(["/b", "/a"]);
		expect(f.workers).toHaveLength(3);
	} finally {
		await f.close();
	}
});
test("account rotation excludes duplicate logins when the exhausted account's reading predates the failure", async () => {
	const f = fixture(undefined, {
		quota: async () => [
			quota(null, 100, { fetchedAt: new Date(NOW - 60_000) }),
			quota("/duplicate", 1, { email: "standard@example.test" }),
			quota("/other", 20),
		],
	});
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(f.moves).toEqual(["/other"]);
	} finally {
		await f.close();
	}
});
test("live background tools prevent automatic worker replacement", async () => {
	const f = fixture();
	try {
		await until(() => f.events.length > 0);
		f.worker(0).queue.push({
			kind: "session",
			session: {
				backgroundTasks: [
					{
						id: "task",
						kind: "process",
						name: "server",
						startedAtMs: NOW,
						canStop: true,
					},
				],
			},
		});
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		expect(f.workers).toHaveLength(1);
	} finally {
		await f.close();
	}
});

test("model changes cancel a pending continuation", async () => {
	const f = fixture(
		{ switchAccounts: false, resumeAtReset: true },
		{
			quota: async () => [quota(null, 100)],
			wait: async (_ms, signal) => {
				await new Promise<void>((resolve) =>
					signal.addEventListener("abort", () => resolve(), { once: true }),
				);
			},
		},
	);
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() => f.statuses.some((s) => s.phase === "waiting"));
		f.adapter.setConfigOption("model", "opus");
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		expect(f.workers).toHaveLength(1);
	} finally {
		await f.close();
	}
});

test("quota recovery releases the queue after continuing a refused turn without a subscriber", async () => {
	const { createTestRuntime } = await import(
		"../../../chat-runtime/src/testing/testRuntime"
	);
	const { randomUUID } = await import("node:crypto");
	const workers: Worker[] = [];
	let account: SessionAccount = {
		agent: "claude",
		selection: null,
		credentialKind: "subscription",
		identity: "identity",
	};
	const adapter = new ForkQuotaRecoveryAdapter(
		{
			create: (selection) => {
				account = {
					...account,
					selection: selection ?? null,
					email: `${selection ?? "standard"}@example.test`,
				};
				const worker = new Worker();
				workers.push(worker);
				return worker;
			},
			settings: () => ({ switchAccounts: true, resumeAtReset: false }),
			account: () => account,
			quota: async () => [quota(null, 100), quota("/b", 10)],
			move: async () => {},
			selected: () => {},
			status: () => {},
			now: () => NOW,
		},
		null,
	);
	const runtime = createTestRuntime({
		harnesses: new Map([["claude-acp", () => adapter]]),
	});
	try {
		const { sessionId } = runtime.commands.createSession({
			commandId: randomUUID(),
			scopeId: "workspace",
			harness: "claude-acp",
			cwd: "/tmp/repo",
		});
		await until(() => runtime.live.get(sessionId)?.state.status === "idle");
		const send = (text: string) =>
			runtime.commands.prompt({
				commandId: randomUUID(),
				sessionId,
				clientId: text,
				content: [{ type: "text", text }],
			});
		send("original");
		await until(() => runtime.live.get(sessionId)?.turn?.status === "running");
		expect(send("next task").queued).toBe(true);
		const first = workers[0];
		if (!first) throw new Error("worker missing");
		const subscription = runtime.subscribe(
			sessionId,
			{ deltas: [] },
			{ send: () => {}, close: () => {} },
		);
		first.queue.push({
			kind: "session",
			session: { usageLimit: { hitAtMs: NOW, resetsAtMs: NOW + 300_000 } },
		});
		await until(
			() => runtime.live.get(sessionId)?.state.queuePausedByLimit === true,
		);
		subscription.unsubscribe();
		first.fail();
		await until(() => workers[1]?.prompts.length === 1);
		await until(
			() => runtime.live.get(sessionId)?.state.usageLimit === undefined,
		);
		expect(runtime.live.get(sessionId)?.state.queuePausedByLimit).toBe(false);
		expect(runtime.live.get(sessionId)?.queuedCount).toBe(1);
		const second = workers[1];
		if (!second) throw new Error("worker missing");
		second.finish();
		await until(() => second.prompts.length === 2);
		expect(second.prompts[1]).toEqual([{ type: "text", text: "next task" }]);
	} finally {
		await runtime.dispose();
	}
});

test("a login that becomes API-billed during launch receives no automatic prompt", async () => {
	let workerCount = 0;
	const workers: Worker[] = [];
	const f = fixture(undefined, {
		create: () => {
			workerCount++;
			const worker = new Worker();
			workers.push(worker);
			return worker;
		},
		account: () => ({
			agent: "claude",
			selection: workerCount === 1 ? null : "/b",
			credentialKind: workerCount === 1 ? "subscription" : "api_key",
			identity: "identity",
			email: workerCount === 1 ? "standard@example.test" : "/b@example.test",
		}),
	});
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		workers[0]?.fail();
		await until(() =>
			f.events.some((e) => e.kind === "session" && e.session.status === "dead"),
		);
		expect(workers[1]?.prompts).toEqual([]);
		expect(f.selected).toEqual([]);
	} finally {
		await f.close();
	}
});

test("Stop during a replacement worker bootstrap prevents a delayed automatic prompt", async () => {
	const workers: Worker[] = [];
	class SlowWorker extends Worker {
		start(options: HarnessStartOptions) {
			this.starts.push(options);
			return this.queue.iterable();
		}
	}
	const f = fixture(undefined, {
		create: () => {
			const worker = workers.length ? new SlowWorker() : new Worker();
			workers.push(worker);
			return worker;
		},
		account: () => ({
			agent: "claude",
			selection: workers.length === 1 ? null : "/b",
			credentialKind: "subscription",
			identity: "identity",
			email: workers.length === 1 ? "standard@example.test" : "/b@example.test",
		}),
	});
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		workers[0]?.fail();
		await until(() => workers.length === 2);
		expect(f.statuses.at(-1)?.phase).toBe("switching");
		f.adapter.cancelTurn();
		workers[1]?.queue.push({
			kind: "session",
			session: { status: "idle", harnessSessionId: "native-id" },
		});
		await until(() =>
			f.events.some(
				(e) => e.kind === "turn" && e.turn.status === "interrupted",
			),
		);
		expect(workers[1]?.prompts).toEqual([]);
	} finally {
		await f.close();
	}
});

test("enabling account switching after a quota failure continues the current chat once", async () => {
	const f = fixture({ switchAccounts: false, resumeAtReset: false });
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "original task" }]);
		f.worker(0).fail();
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		f.prefs.switchAccounts = true;
		f.adapter.changed();
		f.adapter.changed();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(f.moves).toEqual(["/b"]);
		expect(f.worker(1).starts[0]).toMatchObject({
			modelId: "sonnet",
			modeId: "plan",
			resume: { harnessSessionId: "native-id" },
			strictResume: true,
		});
		expect(f.worker(1).prompts).toHaveLength(1);
		expect(
			f.events
				.filter((e) => e.kind === "turn")
				.every((e) => e.kind === "turn" && e.turn.id === "turn-1"),
		).toBe(true);
	} finally {
		await f.close();
	}
});

test("enabling reset wait after a quota failure waits then resumes without changing accounts", async () => {
	let time = NOW,
		calls = 0;
	const waits: number[] = [];
	const f = fixture(
		{ switchAccounts: false, resumeAtReset: false },
		{
			now: () => time,
			quota: async () => [
				quota(null, ++calls === 1 ? 100 : 10, {
					fetchedAt: new Date(time),
					windows: [
						{
							id: "five_hour",
							label: "Session",
							usedPercent: calls === 1 ? 100 : 10,
							resetsAt: new Date(time + 300_000),
						},
					],
				}),
			],
			wait: async (ms) => {
				waits.push(ms);
				time += ms;
			},
		},
	);
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		f.prefs.resumeAtReset = true;
		f.adapter.changed();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(waits).toEqual([300_000]);
		expect(f.statuses.some((s) => s.phase === "waiting")).toBe(true);
		expect(f.moves).toEqual([]);
		expect(f.selected).toEqual([null]);
	} finally {
		await f.close();
	}
});

test("late activation uses the original quota failure time when fresh quota is already available", async () => {
	let time = NOW;
	const waits: number[] = [];
	const f = fixture(
		{ switchAccounts: false, resumeAtReset: false },
		{
			now: () => time,
			quota: async () => [
				quota(null, 10, {
					fetchedAt: new Date(time),
					windows: [
						{
							id: "five_hour",
							label: "Session",
							usedPercent: 10,
							resetsAt: new Date(time + 300_000),
						},
					],
				}),
			],
			wait: async (ms) => {
				waits.push(ms);
				time += ms;
			},
		},
	);
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		time += 600_000;
		f.prefs.resumeAtReset = true;
		f.adapter.changed();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(waits).toEqual([]);
		expect(f.moves).toEqual([]);
	} finally {
		await f.close();
	}
});

test("late opt-in never resurrects a task after Stop, a new prompt, a model change, or an unrelated failure", async () => {
	for (const action of ["stop", "prompt", "model", "other-error"]) {
		const f = fixture({ switchAccounts: false, resumeAtReset: false });
		try {
			await until(() => f.events.length > 0);
			f.adapter.prompt([{ type: "text", text: "task" }]);
			f.worker(0).fail();
			await until(() =>
				f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
			);
			if (action === "stop") f.adapter.cancelTurn();
			if (action === "prompt")
				f.adapter.prompt([{ type: "text", text: "new task" }]);
			if (action === "model") f.adapter.setConfigOption("model", "opus");
			if (action === "other-error") {
				f.worker(0).fail("session/prompt: HTTP 429 rate_limit_error");
				await until(() =>
					f.events.some(
						(e) => e.kind === "turn" && e.turn.error?.message.includes("429"),
					),
				);
			}
			f.prefs.switchAccounts = true;
			f.adapter.changed();
			for (let i = 0; i < 30; i++) await Promise.resolve();
			expect(f.workers).toHaveLength(1);
			expect(f.moves).toEqual([]);
		} finally {
			await f.close();
		}
	}
});

test("late opt-in is scoped to the captured account identity, native session and 24-hour expiry", async () => {
	for (const action of ["identity", "native", "expiry"]) {
		let time = NOW,
			identity = "identity";
		const f = fixture(
			{ switchAccounts: false, resumeAtReset: false },
			{
				now: () => time,
				account: () => ({
					agent: "claude",
					selection: null,
					credentialKind: "subscription",
					identity,
				}),
			},
		);
		try {
			await until(() => f.events.length > 0);
			f.adapter.prompt([{ type: "text", text: "task" }]);
			f.worker(0).fail();
			await until(() =>
				f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
			);
			if (action === "identity") identity = "another-login";
			if (action === "expiry") time += 24 * 60 * 60_000;
			if (action === "native") {
				f.worker(0).queue.push({
					kind: "session",
					session: { harnessSessionId: "another-session" },
				});
				await until(() =>
					f.events.some(
						(e) =>
							e.kind === "session" &&
							e.session.harnessSessionId === "another-session",
					),
				);
			}
			f.prefs.switchAccounts = true;
			f.adapter.changed();
			for (let i = 0; i < 30; i++) await Promise.resolve();
			expect(f.workers).toHaveLength(1);
		} finally {
			await f.close();
		}
	}
});

test("late activation reopens the interrupted turn in the real runtime and keeps later prompts queued", async () => {
	const { createTestRuntime } = await import(
		"../../../chat-runtime/src/testing/testRuntime"
	);
	const { randomUUID } = await import("node:crypto");
	const workers: Worker[] = [];
	const prefs = { switchAccounts: false, resumeAtReset: false };
	let account: SessionAccount = {
		agent: "claude",
		selection: null,
		credentialKind: "subscription",
		identity: "identity",
		email: "standard@example.test",
	};
	const adapter = new ForkQuotaRecoveryAdapter(
		{
			create: (selection) => {
				account = {
					...account,
					selection: selection ?? null,
					email: `${selection ?? "standard"}@example.test`,
				};
				const worker = new Worker();
				workers.push(worker);
				return worker;
			},
			settings: () => prefs,
			account: () => account,
			quota: async () => [quota(null, 100), quota("/b", 10)],
			move: async () => {},
			selected: () => {},
			status: () => {},
			now: () => NOW,
		},
		null,
	);
	const runtime = createTestRuntime({
		harnesses: new Map([["claude-acp", () => adapter]]),
	});
	try {
		const { sessionId } = runtime.commands.createSession({
			commandId: randomUUID(),
			scopeId: "workspace",
			harness: "claude-acp",
			cwd: "/tmp/repo",
		});
		await until(() => runtime.live.get(sessionId)?.state.status === "idle");
		const send = (text: string) =>
			runtime.commands.prompt({
				commandId: randomUUID(),
				sessionId,
				clientId: text,
				content: [{ type: "text", text }],
			});
		send("original");
		await until(() => runtime.live.get(sessionId)?.turn?.status === "running");
		workers[0]?.fail();
		await until(() => runtime.live.get(sessionId)?.turn?.status === "failed");
		prefs.switchAccounts = true;
		adapter.changed();
		await until(() => workers[1]?.prompts.length === 1);
		await until(() => runtime.live.get(sessionId)?.turn?.status === "running");
		expect(runtime.live.get(sessionId)?.turn?.id).toBe("turn-1");
		expect(send("next task").queued).toBe(true);
		expect(workers[0]?.prompts).toEqual([[{ type: "text", text: "original" }]]);
		workers[1]?.finish();
		await until(() => workers[1]?.prompts.length === 2);
		expect(workers[1]?.prompts[1]).toEqual([
			{ type: "text", text: "next task" },
		]);
	} finally {
		await runtime.dispose();
	}
});

test("CLI login is never suggested even with the highest quota", () => {
	const rows = [
		quota("/current", 100),
		quota(null, 0, { isDefault: true }),
		quota("/isolated", 53),
	];
	expect(
		suggestedRecoveryAccount(rows, "/current", undefined, new Map(), NOW)
			?.selection,
	).toBe("/isolated");
	expect(
		suggestedRecoveryAccount(
			rows.slice(0, 2),
			"/current",
			undefined,
			new Map(),
			NOW,
		),
	).toBeUndefined();
});

test("Codex rotation preserves session, model and Full access and never selects another provider", async () => {
	const f = fixture(undefined, {
		agent: "codex",
		quota: async () => [
			quota(null, 100, { agent: "codex" }),
			quota("/claude", 0),
			quota("/codex", 25, { agent: "codex" }),
		],
	});
	try {
		await until(() => f.events.length > 0);
		f.adapter.setMode("superset-full-access");
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail("session/prompt: Internal error", "usageLimitExceeded");
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(f.moves).toEqual(["/codex"]);
		expect(f.worker(1).starts[0]).toMatchObject({
			resume: { harnessSessionId: "native-id" },
			strictResume: true,
			modelId: "sonnet",
			modeId: "superset-full-access",
		});
		expect(
			f.events.filter((e) => e.kind === "item" && e.item.id === "old"),
		).toEqual([]);
	} finally {
		await f.close();
	}
});
test("Codex wait can be enabled after quota failure, checks fresh quota and resumes on the same login", async () => {
	let time = NOW;
	let polls = 0;
	const f = fixture(
		{ switchAccounts: false, resumeAtReset: false },
		{
			agent: "codex",
			now: () => time,
			quota: async () => [
				quota(null, ++polls > 1 ? 10 : 100, {
					agent: "codex",
					fetchedAt: new Date(time),
					windows: [
						{
							id: "primary",
							label: "Session",
							usedPercent: polls > 1 ? 10 : 100,
							resetsAt: new Date(time + 300000),
						},
					],
				}),
			],
			wait: async (ms) => {
				time += ms;
			},
		},
	);
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail("session/prompt: Internal error", "usageLimitExceeded");
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		f.prefs.resumeAtReset = true;
		f.adapter.changed();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(polls).toBe(2);
		expect(f.moves).toEqual([]);
		expect(f.selected).toEqual([null]);
	} finally {
		await f.close();
	}
});
test("Codex ignores rate limits, authentication, budget and context errors even if their text mentions a usage limit", () => {
	for (const code of [
		"rateLimitExceeded",
		"unauthorized",
		"sessionBudgetExceeded",
		"contextWindowExceeded",
	])
		expect(
			isAccountQuotaFailure("codex", {
				message: "session/prompt: You've hit your usage limit.",
				providerCode: code,
			}),
		).toBe(false);
	for (const message of [
		"session/prompt: You’ve hit your usage limit. Try again later.",
		"session/prompt: Internal error: You've hit your usage limit.",
	])
		expect(isAccountQuotaFailure("codex", { message })).toBe(true);
	expect(
		isAccountQuotaFailure("grok", {
			message: "You've hit your usage limit",
			providerCode: "usageLimitExceeded",
		}),
	).toBe(false);
	expect(
		suggestedRecoveryAccount(
			[
				quota("/codex", 20, { agent: "codex" }),
				quota(null, 0, { agent: "codex" }),
				quota("/claude", 0),
			],
			null,
			undefined,
			new Map(),
			NOW,
			"codex",
		)?.selection,
	).toBe("/codex");
});
test("Codex Stop while waiting prevents a later reset from restarting the chat", async () => {
	let release = () => {};
	const f = fixture(
		{ switchAccounts: false, resumeAtReset: true },
		{
			agent: "codex",
			quota: async () => [quota(null, 100, { agent: "codex" })],
			wait: () =>
				new Promise<void>((resolve) => {
					release = resolve;
				}),
		},
	);
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail("session/prompt: Internal error", "usageLimitExceeded");
		await until(() => f.statuses.some((s) => s.nextCheckAt !== undefined));
		f.adapter.cancelTurn();
		release();
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		expect(f.workers).toHaveLength(1);
		expect(f.moves).toEqual([]);
	} finally {
		release();
		await f.close();
	}
});
test("Codex JSON-RPC error data survives the ACP runtime for quota recovery", async () => {
	const events: AdapterEvent[] = [];
	const adapter = createAcpAdapter({
		command: "fake-codex-acp",
		createTransport: (_options, handlers) => ({
			close: async () => {},
			send: (line) => {
				const frame = JSON.parse(line);
				if (frame.id === undefined || !frame.method) return;
				queueMicrotask(() =>
					handlers.onLine(
						JSON.stringify({
							jsonrpc: "2.0",
							id: frame.id,
							...(frame.method === "session/prompt"
								? {
										error: {
											code: -32603,
											message: "Internal error",
											data: {
												message:
													"You’ve hit your usage limit. Try again later.",
												codexErrorInfo: "usageLimitExceeded",
											},
										},
									}
								: {
										result:
											frame.method === "initialize"
												? {
														protocolVersion: 2,
														info: { name: "Codex" },
														capabilities: {},
													}
												: frame.method === "session/new"
													? { sessionId: "native-id" }
													: null,
									}),
						}),
					),
				);
			},
		}),
	});
	const pump = (async () => {
		for await (const e of adapter.start({ cwd: "/tmp" })) events.push(e);
	})();
	try {
		await until(() =>
			events.some((e) => e.kind === "session" && e.session.status === "idle"),
		);
		adapter.prompt([{ type: "text", text: "task" }]);
		await until(() =>
			events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
		);
		const event = events.find(
			(e) => e.kind === "turn" && e.turn.status === "failed",
		);
		expect(event?.kind === "turn" && event.turn.error?.providerCode).toBe(
			"usageLimitExceeded",
		);
		expect(
			event?.kind === "turn" &&
				isAccountQuotaFailure("codex", event.turn.error),
		).toBe(true);
	} finally {
		await adapter.dispose();
		await pump;
	}
});

test.each([
	false,
	true,
])("Codex reset wait with background processes keeps the live worker (already enabled: %s)", async (alreadyEnabled) => {
	let time = NOW,
		polls = 0;
	const f = fixture(
		{ switchAccounts: false, resumeAtReset: alreadyEnabled },
		{
			agent: "codex",
			now: () => time,
			quota: async () => [
				quota(null, ++polls === 1 ? 100 : 10, {
					agent: "codex",
					fetchedAt: new Date(time),
					windows: [
						{
							id: "primary",
							label: "Session",
							usedPercent: polls === 1 ? 100 : 10,
							resetsAt: new Date(time + 300000),
						},
					],
				}),
				quota("/other", 0, { agent: "codex", fetchedAt: new Date(time) }),
			],
			wait: async (ms) => {
				time += ms;
			},
		},
	);
	try {
		await until(() => f.events.length > 0);
		f.worker(0).queue.push({
			kind: "session",
			session: {
				backgroundTasks: [
					{
						id: "server",
						kind: "process",
						name: "dev server",
						startedAtMs: NOW,
						canStop: true,
					},
				],
			},
		});
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail(
			"session/prompt: Internal error: Your workspace is out of credits.",
			"usageLimitExceeded",
		);
		if (!alreadyEnabled) {
			await until(() =>
				f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
			);
			f.prefs.resumeAtReset = true;
			f.adapter.changed();
		}
		await until(() => f.worker(0).prompts.length === 2);
		expect(polls).toBe(2);
		expect(f.workers).toHaveLength(1);
		expect(f.worker(0).disposed).toBe(false);
		expect(f.moves).toEqual([]);
		expect(f.statuses.some((s) => s.phase === "waiting")).toBe(true);
		f.worker(0).finish();
		await until(() =>
			f.events.some((e) => e.kind === "turn" && e.turn.status === "completed"),
		);
	} finally {
		await f.close();
	}
});

test.each([
	false,
	true,
])("reset recovery tolerates missing initial quota (switch also enabled: %s)", async (switchAccounts) => {
	let time = NOW,
		polls = 0;
	const f = fixture(
		{ switchAccounts, resumeAtReset: true },
		{
			now: () => time,
			quota: async () =>
				++polls === 1
					? []
					: [
							quota(null, 10, {
								fetchedAt: new Date(time),
								windows: [
									{
										id: "five_hour",
										label: "Session",
										usedPercent: 10,
										resetsAt: new Date(time + 300_000),
									},
								],
							}),
						],
			wait: async (ms) => {
				time += ms;
			},
		},
	);
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(f.selected).toEqual([null]);
		expect(f.moves).toEqual([]);
	} finally {
		await f.close();
	}
});

for (const agent of ["claude", "codex"] as const) {
	for (const initiallyAvailable of [true, false]) {
		test(`${agent} Switch, or wait ${initiallyAvailable ? "switches immediately" : "waits then switches"} to a verified account`, async () => {
			let time = NOW,
				polls = 0;
			const waits: number[] = [];
			const f = fixture(
				{ switchAccounts: true, resumeAtReset: true },
				{
					agent,
					now: () => time,
					quota: async () => {
						polls++;
						return [
							quota(null, 100, { agent, fetchedAt: new Date(time) }),
							quota("/other", initiallyAvailable || polls > 1 ? 10 : 100, {
								agent,
								fetchedAt: new Date(time),
								windows: [
									{
										id: "five_hour",
										label: "Session",
										usedPercent: initiallyAvailable || polls > 1 ? 10 : 100,
										resetsAt: new Date(time + 300_000),
									},
								],
							}),
						];
					},
					wait: async (ms) => {
						waits.push(ms);
						time += ms;
					},
				},
			);
			try {
				await until(() => f.events.length > 0);
				f.adapter.prompt([{ type: "text", text: "task" }]);
				if (agent === "codex")
					f.worker(0).fail(
						"session/prompt: Internal error",
						"usageLimitExceeded",
					);
				else f.worker(0).fail();
				await until(() => f.workers[1]?.prompts.length === 1);
				expect(f.moves).toEqual(["/other"]);
				expect(waits.length).toBe(initiallyAvailable ? 0 : 1);
				expect(f.worker(1).starts[0]).toMatchObject({
					strictResume: true,
					resume: { harnessSessionId: "native-id" },
					modelId: "sonnet",
					modeId: "plan",
				});
			} finally {
				await f.close();
			}
		});
	}
}

test("reset continuation renews a stale login on the host without reopening the workspace", async () => {
	let time = NOW;
	let renewed = false;
	const probes: unknown[] = [];
	const source: SessionAccount = {
		agent: "claude",
		selection: null,
		credentialKind: "subscription",
		identity: "identity",
	};
	const f = fixture(
		{ switchAccounts: false, resumeAtReset: true },
		{
			now: () => time,
			quota: () =>
				forkRecoveryQuota("claude", source, {
					read: async () => [
						quota(null, renewed ? 10 : 100, {
							status: time === NOW || renewed ? "ok" : "token_stale",
							fetchedAt: new Date(time),
							windows: [
								{
									id: "five_hour",
									label: "Session",
									usedPercent: renewed ? 10 : 100,
									resetsAt: new Date(time + 300_000),
								},
							],
						}),
					],
					probe: async (agent, selection) => {
						probes.push({ agent, selection });
						renewed = true;
						return { status: "checked" };
					},
					validate: async () => true,
				}),
			wait: async (ms) => {
				time += ms;
			},
		},
	);
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(probes).toEqual([{ agent: "claude", selection: null }]);
		expect(f.moves).toEqual([]);
		expect(f.worker(1).prompts[0]?.[0]).toMatchObject({
			type: "text",
			text: expect.stringContaining("Continue the interrupted task"),
		});
	} finally {
		await f.close();
	}
});

test("a throttled backup account does not postpone the current account's reset", async () => {
	let now = NOW;
	const waits: number[] = [];
	const f = fixture(
		{ switchAccounts: true, resumeAtReset: true },
		{
			now: () => now,
			quota: async () => [
				quota(null, now === NOW ? 100 : 5, {
					fetchedAt: new Date(now),
					windows: [
						{
							id: "five_hour",
							label: "Session",
							usedPercent: now === NOW ? 100 : 5,
							resetsAt: new Date(now + 300_000),
						},
					],
				}),
				quota("/backup", 100, {
					status: "unavailable",
					retryAt: new Date(NOW + 25 * 60 * 60_000),
				}),
			],
			wait: async (ms) => {
				waits.push(ms);
				now += ms;
			},
		},
	);
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(waits).toEqual([300_000]);
		expect(f.moves).toEqual([]);
		expect(f.selected).toEqual([null]);
	} finally {
		await f.close();
	}
});

test.each([
	1, 2,
])("a temporary quota-read failure keeps reset continuation scheduled without a UI refresh (read %s)", async (failedRead) => {
	let time = NOW;
	let reads = 0;
	const f = fixture(
		{ switchAccounts: false, resumeAtReset: true },
		{
			now: () => time,
			quota: async () => {
				if (++reads === failedRead)
					throw new Error("network temporarily unavailable");
				if (reads < failedRead) return [quota(null, 100)];
				return [
					quota(null, 10, {
						fetchedAt: new Date(time),
						windows: [
							{
								id: "five_hour",
								label: "Session",
								usedPercent: 10,
								resetsAt: new Date(time + 300_000),
							},
						],
					}),
				];
			},
			wait: async (ms) => {
				time += ms;
			},
		},
	);
	try {
		await until(() => f.events.length > 0);
		f.adapter.prompt([{ type: "text", text: "task" }]);
		f.worker(0).fail();
		await until(() => f.workers[1]?.prompts.length === 1);
		expect(reads).toBe(failedRead + 1);
		expect(time - NOW).toBe(failedRead * 300_000);
		expect(f.moves).toEqual([]);
	} finally {
		await f.close();
	}
});

test("a weekly limit that resets in five days is waited for, and one past the window says why it stopped", async () => {
	const DAY = 24 * 60 * 60_000;
	for (const days of [5, 9]) {
		let time = NOW;
		const reset = NOW + days * DAY;
		const f = fixture(
			{ switchAccounts: false, resumeAtReset: true },
			{
				now: () => time,
				quota: async () => [
					quota(null, time >= reset ? 5 : 100, {
						fetchedAt: new Date(time),
						windows: [
							{
								id: "seven_day",
								label: "Weekly",
								usedPercent: time >= reset ? 5 : 100,
								resetsAt: new Date(time >= reset ? time + 7 * DAY : reset),
							},
						],
					}),
				],
				wait: async (ms) => {
					time += ms;
				},
			},
		);
		try {
			await until(() => f.events.length > 0);
			f.adapter.prompt([{ type: "text", text: "task" }]);
			f.worker(0).fail();
			if (days === 5) {
				await until(() => f.workers[1]?.prompts.length === 1);
				expect(time).toBe(reset);
				expect(f.statuses).toContainEqual({
					phase: "waiting",
					nextCheckAt: reset,
				});
			} else {
				await until(() =>
					f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
				);
				expect(f.workers).toHaveLength(1);
				expect(f.statuses.at(-1)).toEqual({
					phase: "stopped",
					reason: "too_late",
				});
			}
		} finally {
			await f.close();
		}
	}
});

test("a failed read of the other accounts is retried before the switch gives up", async () => {
	for (const recovers of [true, false]) {
		let reads = 0;
		const waits: number[] = [];
		const f = fixture(undefined, {
			quota: async () => {
				reads++;
				return [
					quota(null, 100),
					quota("/b", 15, {
						status: recovers && reads > 1 ? "ok" : "unavailable",
					}),
				];
			},
			wait: async (ms) => {
				waits.push(ms);
			},
		});
		try {
			await until(() => f.events.length > 0);
			f.adapter.prompt([{ type: "text", text: "task" }]);
			f.worker(0).fail();
			if (recovers) {
				await until(() => f.workers[1]?.prompts.length === 1);
				expect(f.moves).toEqual(["/b"]);
				expect(waits).toEqual([60_000]);
			} else {
				await until(() =>
					f.events.some((e) => e.kind === "turn" && e.turn.status === "failed"),
				);
				expect(waits).toEqual([60_000, 60_000, 60_000]);
				expect(f.statuses.at(-1)).toEqual({
					phase: "stopped",
					reason: "no_account",
				});
				f.adapter.prompt([{ type: "text", text: "again" }]);
				expect(f.statuses.at(-1)).toEqual({ phase: "idle" });
			}
		} finally {
			await f.close();
		}
	}
});
