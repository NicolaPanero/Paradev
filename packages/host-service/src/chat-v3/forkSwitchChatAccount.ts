import { randomUUID } from "node:crypto";
import { CONTINUE_PROMPT } from "@superset/chat/core";
import type { UserContent } from "@superset/chat/protocol";
import type { ChatRuntime } from "@superset/chat-runtime";
import { TRPCError } from "@trpc/server";
import { forkAssertBotAccount } from "../fork-bots/fork-bot-sandbox";
import { agentAccountOptions } from "../trpc/router/agents/account-selection";
import { assertIsolatedAccount } from "../trpc/router/usage/fork-isolated-accounts";
import type { HostServiceContext } from "../types";
import { chatAccountKey } from "./forkChatKeepsAccount";
import {
	forkMoveWorkspaceChat,
	type SwitchableAgent,
} from "./forkMoveChatSession";
import { readRecovery, writeRecovery } from "./forkQuotaRecoveryStore";

const HARNESS_AGENTS: Record<string, SwitchableAgent | undefined> = {
	"claude-acp": "claude",
	"codex-acp": "codex",
};

export interface ForkSwitchChatAccountInput {
	workspaceId: string;
	terminalId: string;
	chatSessionId: string;
	sessionId: string;
	targetSelection: string | null;
	/** Runs the queue on the new login, or a plain "Continue" when it is empty. */
	continueTask?: boolean;
}

export type ForkSwitchChatAccountResult =
	| { switched: true; sessionId: string; moved: boolean }
	| {
			switched: false;
			sessionId: string;
			moved: false;
			error: string;
			/** Queued messages no session holds any more: neither login could open the chat. */
			prompts?: UserContent[][];
	  };

type SwitchDependencies = {
	validateTarget(): Promise<void>;
	/** `empty`: no login holds a transcript, so the chat never ran a turn. */
	move(): Promise<{ moved: boolean; empty?: boolean }>;
	clearRecovery(): void;
	now?: () => number;
	wait?: (ms: number) => Promise<void>;
	graceMs?: number;
	readinessMs?: number;
};

const switching = new WeakMap<ChatRuntime, Set<string>>();

type LiveChat = NonNullable<ReturnType<ChatRuntime["live"]["get"]>>;

/** A chat that died before its agent answered, as when its login expired,
 * still names the conversation it was reopening. */
function nativeSessionId(live: LiveChat): string | undefined {
	return (
		live.state.harnessSessionId ??
		(live.state.status === "dead"
			? live.launchOptions?.resume?.harnessSessionId
			: undefined)
	);
}

export async function forkSwitchChatAccount(
	runtime: ChatRuntime,
	input: ForkSwitchChatAccountInput,
	deps: SwitchDependencies,
): Promise<ForkSwitchChatAccountResult> {
	let pending = switching.get(runtime);
	if (!pending) {
		pending = new Set();
		switching.set(runtime, pending);
	}
	if (pending.has(input.sessionId))
		throw new TRPCError({
			code: "CONFLICT",
			message: "account_switch_in_progress",
		});
	pending.add(input.sessionId);
	try {
		const live = runtime.live.get(input.chatSessionId);
		if (
			!live ||
			live.scopeId !== input.workspaceId ||
			live.terminalId !== input.terminalId ||
			!HARNESS_AGENTS[live.harness] ||
			nativeSessionId(live) !== input.sessionId
		)
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message: "chat_account_source_changed",
			});
		await deps.validateTarget();
		const launch = live.launchOptions;
		if (
			!launch ||
			runtime.live.get(input.chatSessionId) !== live ||
			nativeSessionId(live) !== input.sessionId
		)
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message: "chat_account_source_changed",
			});
		const modeId = live.state.modeId ?? launch.modeId;
		const modelId = live.state.modelId ?? launch.modelId;
		live.cancelTurn(undefined, true);
		const now = deps.now ?? Date.now;
		const wait =
			deps.wait ??
			((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
		const deadline = now() + (deps.graceMs ?? 1500);
		while (
			now() < deadline &&
			(live.turn?.status === "running" ||
				live.state.status === "awaiting_input")
		)
			await wait(Math.min(50, deadline - now()));
		const pausedPrompts = live.queueState.prompts.map(
			(prompt) => prompt.content,
		);
		const stop = async (sessionId: string) => {
			try {
				await runtime.commands.closeSession({ sessionId });
			} catch (cause) {
				throw new TRPCError({
					code: "INTERNAL_SERVER_ERROR",
					message: "chat_account_stop_unconfirmed",
					cause,
				});
			}
		};
		const awaitReady = async (sessionId: string, fresh: boolean) => {
			const readyBy = now() + (deps.readinessMs ?? 45_000);
			while (true) {
				const current = runtime.live.get(sessionId);
				if (!current || current.state.status === "dead")
					throw new Error("chat_account_bootstrap_failed");
				if (current.state.status !== "starting") {
					if (!fresh && current.state.harnessSessionId !== input.sessionId)
						throw new Error("chat_account_resume_mismatch");
					return;
				}
				if (now() >= readyBy) throw new Error("chat_account_bootstrap_timeout");
				await wait(Math.min(50, readyBy - now()));
			}
		};
		await stop(input.chatSessionId);
		const reopen = async (
			accountSelection: string | null | undefined,
			prompts: { run: UserContent[][]; paused: UserContent[][] },
			fresh = false,
		) => {
			const { resume: _resume, strictResume: _strict, ...rest } = launch;
			const created = runtime.commands.createSession({
				...rest,
				commandId: randomUUID(),
				modeId,
				modelId,
				accountSelection,
				...(fresh
					? {}
					: {
							strictResume: true,
							resume: { harnessSessionId: input.sessionId },
						}),
			});
			try {
				runtime.live
					.require(created.sessionId)
					.promptOnceStarted(prompts.run, prompts.paused);
				await awaitReady(created.sessionId, fresh);
			} catch (error) {
				await stop(created.sessionId);
				return { ready: false as const, error };
			}
			return { ready: true as const, sessionId: created.sessionId };
		};
		const recover = async (
			error: unknown,
		): Promise<ForkSwitchChatAccountResult> => {
			const source = await reopen(launch.accountSelection, {
				run: [],
				paused: pausedPrompts,
			});
			if (!source.ready) {
				console.warn("[fork-accounts] chat lost both logins", source.error);
				return {
					switched: false,
					sessionId: input.chatSessionId,
					moved: false,
					error: "chat_account_recovery_failed",
					prompts: pausedPrompts,
				};
			}
			return {
				switched: false,
				sessionId: source.sessionId,
				moved: false,
				error: error instanceof Error ? error.message : String(error),
			};
		};
		let moved: { moved: boolean; empty?: boolean };
		try {
			moved = await deps.move();
			deps.clearRecovery();
		} catch (error) {
			return await recover(error);
		}
		const continued: UserContent[][] = pausedPrompts.length
			? pausedPrompts
			: [[{ type: "text", text: CONTINUE_PROMPT }]];
		const target = await reopen(
			input.targetSelection,
			input.continueTask
				? { run: continued, paused: [] }
				: { run: [], paused: pausedPrompts },
			moved.empty === true,
		);
		if (!target.ready) return await recover(target.error);
		return {
			switched: true,
			sessionId: target.sessionId,
			moved: moved.moved,
		};
	} finally {
		pending.delete(input.sessionId);
	}
}

export async function switchChatAccount(
	ctx: HostServiceContext,
	input: ForkSwitchChatAccountInput,
): Promise<ForkSwitchChatAccountResult> {
	const runtime = ctx.runtime.chat?.();
	if (!runtime)
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "chat_runtime_unavailable",
		});
	const launch = runtime.live.get(input.chatSessionId);
	const agent = HARNESS_AGENTS[launch?.harness ?? ""] ?? "claude";
	const remembered = readRecovery(
		ctx.db,
		input.workspaceId,
		chatAccountKey(agent, input.sessionId),
	);
	return forkSwitchChatAccount(runtime, input, {
		validateTarget: async () => {
			if (input.targetSelection !== null)
				await assertIsolatedAccount(agent, input.targetSelection);
			const options = await agentAccountOptions(agent);
			if (!options.some((option) => option.selection === input.targetSelection))
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "account_selection_unavailable",
				});
			await forkAssertBotAccount(
				ctx.db,
				input.workspaceId,
				agent,
				input.targetSelection,
			);
		},
		move: () =>
			forkMoveWorkspaceChat(ctx.db, input.workspaceId, {
				agent,
				sessionId: input.sessionId,
				current: [
					remembered?.hasSelection ? remembered.accountSelection : undefined,
					launch?.launchOptions?.accountSelection,
				],
				target: input.targetSelection,
			}),
		clearRecovery: () =>
			writeRecovery(ctx.db, input.workspaceId, input.terminalId, {
				hasSelection: false,
				accountSelection: null,
			}),
	});
}
