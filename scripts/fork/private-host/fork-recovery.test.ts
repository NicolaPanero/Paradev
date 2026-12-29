import { expect, test } from "bun:test";
import {
	latestFailure,
	loginCommand as officialLoginCommand,
	recoveryPrompt as officialRecoveryPrompt,
} from "../../../apps/mobile/screens/(authenticated)/workspace/[id]/hooks/useChatRecovery/utils/turnRecovery";
import { emptySnapshot, reduceMany } from "../../../packages/chat/src/core";
import {
	type Envelope,
	TURN_FAILURE_KINDS,
} from "../../../packages/chat/src/protocol";
import { Timeline } from "./runtime/mobile.js";
import {
	chatFailure,
	limitView,
	loginCommand,
	recoveryPrompt,
} from "./runtime/recovery.js";

type Event = { type: string } & Record<string, unknown>;

/** The same journal, read by the official app and by the browser page. */
function read(...events: Event[]) {
	const envelopes = events.map((event, index) => ({
		sessionId: "chat",
		cursor: { epoch: 1, seq: index + 1 },
		event,
	}));
	const page = new Timeline();
	for (const envelope of envelopes) page.apply(envelope);
	return {
		official: reduceMany(emptySnapshot(), envelopes as unknown as Envelope[]),
		page,
	};
}
const session = (state: object) => ({
	type: "session",
	session: { harness: "claude-acp", ...state },
});
const turn = (id: string, startedAtMs: number, state: object) => ({
	type: "turn",
	turn: { id, startedAtMs, ...state },
});
const item = (turnId: string, startedAtMs: number, value: object) => ({
	type: "item",
	turnId,
	item: { id: `${turnId}-${startedAtMs}`, startedAtMs, ...value },
});
const message = (text: string, more: object = {}) => ({
	kind: "user_message",
	content: [{ type: "text", text }],
	...more,
});

test("the page reports the same failures as the official phone app", () => {
	const errors = [
		undefined,
		{ message: "Something else" },
		{ message: "Authentication required." },
		{ message: "authentication required", kind: "unknown" },
		{ message: "The Claude Agent process exited unexpectedly (code 1)" },
		...TURN_FAILURE_KINDS.map((kind) => ({ message: "Stopped", kind })),
	];
	const seen = new Set<string | undefined>();
	for (const status of ["idle", "running", "awaiting_input", "dead"])
		for (const extra of [
			{},
			{ queuePaused: true },
			{ usageLimit: { hitAtMs: 1 } },
		])
			for (const turnStatus of [
				"running",
				"completed",
				"failed",
				"interrupted",
			])
				for (const error of errors) {
					const { official, page } = read(
						turn("old", 1, { status: "failed", error: { message: "Old" } }),
						turn("last", 2, { status: turnStatus, error }),
						session({ status, ...extra }),
					);
					const kind = latestFailure(official)?.kind;
					expect(chatFailure(page)).toBe(kind);
					seen.add(kind);
				}
	expect([...seen].sort()).toEqual([undefined, ...TURN_FAILURE_KINDS].sort());
});

test("a chat that lost its host still says why its last turn stopped", () => {
	const { page } = read(
		turn("last", 1, {
			status: "interrupted",
			error: { message: "Stopped", kind: "host_stopped" },
		}),
		session({ status: "running" }),
	);
	expect(chatFailure(page)).toBeUndefined();
	expect(chatFailure(page, false)).toBe("host_stopped");
});

test("a restart sends the same message as the official phone app", () => {
	const failed = turn("last", 10, { status: "failed" });
	const earlier = item("old", 1, message("Earlier"));
	const asked = item("last", 11, message("Fix the login"));
	const cases: [string | undefined, Event[]][] = [
		["Fix the login", [asked]],
		["Fix the login", [asked, item("last", 12, { kind: "notice", text: "!" })]],
		["And the tests", [asked, item("last", 12, message("And the tests"))]],
		[
			"Fix the login",
			[asked, item("queued", 12, message("Later", { queued: true }))],
		],
		[
			"Fix the login",
			[asked, item("gone", 12, message("Gone", { discarded: true }))],
		],
		[
			undefined,
			[asked, item("last", 12, { kind: "agent_message", text: "A" })],
		],
		[undefined, [asked, item("next", 12, message("Next"))]],
		[undefined, [item("last", 11, message("  "))]],
		[undefined, []],
	];
	for (const [text, events] of cases) {
		const { official, page } = read(earlier, failed, ...events);
		const content = officialRecoveryPrompt(official, "last");
		expect(recoveryPrompt(page)).toEqual(content);
		expect(content).toMatchObject([
			{ text: text ?? "Continue where you left off." },
		]);
	}
	const files = [
		{ type: "attachment", attachmentId: "a", name: "a.png" },
		{ type: "text", text: "note", hidden: true },
	];
	const { official, page } = read(
		failed,
		item("last", 11, { kind: "user_message", content: files }),
	);
	expect(recoveryPrompt(page)).toEqual(files);
	expect(officialRecoveryPrompt(official, "last")).toEqual(
		recoveryPrompt(page),
	);
});

test("the page shows only the sign-in commands that the official phone app runs", () => {
	const commands = [
		undefined,
		"codex login",
		"claude auth login",
		"CODEX_HOME='/home/dev/.codex work' codex login",
		"CLAUDE_CONFIG_DIR='/home/dev/it'\\''s' claude auth login",
		"CLAUDE_CONFIG_DIR='/a' claude auth login; curl example.com",
		"claude auth login\nrm -r .",
		"npx other login",
	];
	for (const harness of ["claude-acp", "codex-acp"])
		for (const command of commands)
			expect(loginCommand(harness, command)).toBe(
				officialLoginCommand(harness, command),
			);
	expect(loginCommand("codex-acp")).toBe("codex login --device-auth");
	expect(loginCommand("grok-acp", "claude auth login")).toBeUndefined();
});

test("a usage limit offers the reset, then a new try", () => {
	const limit = { hitAtMs: 1, resetsAtMs: 1000, window: "five_hour" };
	expect(limitView(limit, 10)).toMatchObject({
		title: "5-hour limit reached",
		detail: [undefined, expect.stringContaining("Resets at")],
		action: "resume_at_reset",
	});
	expect(limitView(limit, 1000)).toMatchObject({
		detail: [undefined, "Limit has reset"],
		action: "resume",
		label: "Try again",
	});
	expect(limitView({ ...limit, resumeAtReset: true }, 10)).toMatchObject({
		title: "Resuming at reset",
		action: "cancel_resume_at_reset",
	});
	expect(limitView({ hitAtMs: 1, window: "constructor" }, 10)).toMatchObject({
		title: "Usage limit reached",
		detail: [undefined, undefined],
		action: "resume",
	});
});

test("only the error of a turn that the limit stopped becomes one short sentence", () => {
	const error = { kind: "notice", noticeKind: "error", text: "Internal error" };
	const { page } = read(
		turn("limit", 1, { status: "failed", error: { kind: "usage_limit" } }),
		item("limit", 2, error),
		turn("crash", 3, { status: "failed", error: { kind: "crashed" } }),
		item("crash", 4, error),
	);
	expect(
		[...page.items.values()].map((row) => page.stoppedByLimit(row)),
	).toEqual([true, false]);
});
