import { randomUUID } from "node:crypto";
import { presetForAcpHarness, sessionSelections } from "@superset/chat/core";
import type { TurnError } from "@superset/chat/protocol";
import type { ChatRuntime } from "@superset/chat-runtime";
import {
	recoveryControllers,
	recoveryKey,
} from "../chat-v3/forkQuotaRecoveryStore";
import {
	forkFlowSession,
	forkOpenChat,
} from "../fork-integrations/fork-flow-chat";
import type { HostServiceContext } from "../types";
import { BACKGROUND_MS, HANDOVER_CHARS } from "./fork-bot-limits";
import { forkWithoutOutsideText } from "./fork-bot-prompts";

export type ForkBotChatCtx = Pick<
	HostServiceContext,
	"db" | "runtime" | "terminalAgentStore"
>;
type Row = ReturnType<ChatRuntime["sessions"]["listByScope"]>[number];

/** `stopped`: its agent does not run. The next message starts it again. */
export type ForkBotChatStatus =
	| "starting"
	| "working"
	| "needs_input"
	| "limited"
	| "idle"
	| "stopped";

export interface ForkBotChatState {
	sessionId: string;
	terminalId: string | null;
	status: ForkBotChatStatus;
	limitResetsAt: number | null;
	context: { used: number; size: number } | null;
	/** When its newest turn ended, for a chat that is open. */
	turnEndedAt: number | null;
	/** What still runs that the agent started. Its end can make the agent go on. */
	background: "agent" | "command" | null;
}

function isRunning(runtime: ChatRuntime, sessionId: string): boolean {
	const live = runtime.live.get(sessionId);
	return !!live && live.state.status !== "dead";
}

function describe(runtime: ChatRuntime, row: Row): ForkBotChatState {
	const live = runtime.live.get(row.sessionId);
	const terminalId = live?.terminalId ?? row.launchTerminalId;
	const known = {
		sessionId: row.sessionId,
		terminalId,
		turnEndedAt: live?.turn?.completedAtMs ?? null,
	};
	if (!live || live.state.status === "dead")
		return {
			...known,
			status: "stopped",
			limitResetsAt: null,
			context: null,
			background: null,
		};
	const { status, usageLimit, contextUsage, backgroundTasks = [] } = live.state;
	const recovery = terminalId
		? recoveryControllers.get(recoveryKey(row.scopeId, terminalId))?.status
		: undefined;
	const waits = recovery?.phase === "waiting";
	return {
		...known,
		status:
			usageLimit || waits
				? "limited"
				: status === "awaiting_input"
					? "needs_input"
					: status === "starting"
						? "starting"
						: status === "running" || live.busy
							? "working"
							: "idle",
		limitResetsAt:
			usageLimit?.resetsAtMs ?? (waits ? recovery.nextCheckAt : null) ?? null,
		context: contextUsage
			? { used: contextUsage.used, size: contextUsage.size }
			: null,
		background: backgroundTasks.some((task) => task.kind === "subagent")
			? "agent"
			: backgroundTasks.length > 0
				? "command"
				: null,
	};
}

/** Whether the agent ended its turn but waits for something that it started. */
export function forkAwaitsOwnWork(
	{ status, background, turnEndedAt }: ForkBotChatState,
	now: number,
): boolean {
	if (status !== "idle" || !background) return false;
	return background === "agent" || now - (turnEndedAt ?? now) < BACKGROUND_MS;
}

/**
 * The chat of a bot: the one that its folder used last. So the bot follows the
 * user who starts another chat there, or who gives the chat to another agent.
 * While it has not answered yet, it is the chat that was asked.
 */
function homeRow(
	runtime: ChatRuntime,
	bot: { workspaceId: string; sessionId: string | null },
	isAsked: boolean,
): Row | null {
	const rows = runtime.sessions
		.listByScope(bot.workspaceId)
		.filter((row) => presetForAcpHarness(row.harness));
	const isOpen = (row: Row) =>
		!row.closedAt || isRunning(runtime, row.sessionId);
	const own = rows.find((row) => row.sessionId === bot.sessionId);
	if (isAsked && own && isOpen(own)) return own;
	const [newest] = rows
		.filter(isOpen)
		.sort((a, b) => b.updatedAt - a.updatedAt);
	return newest ?? own ?? null;
}

export function forkReadBotChat(
	ctx: ForkBotChatCtx,
	bot: { workspaceId: string | null; sessionId: string | null },
	isAsked = false,
): ForkBotChatState | null {
	const { workspaceId, sessionId } = bot;
	const runtime = workspaceId ? ctx.runtime.chat?.() : undefined;
	const row =
		runtime &&
		workspaceId &&
		homeRow(runtime, { workspaceId, sessionId }, isAsked);
	return runtime && row ? describe(runtime, row) : null;
}

/** The chat of an agent that works for a bot. */
export function forkReadWorkChat(
	ctx: ForkBotChatCtx,
	work: {
		workspaceId: string | null;
		terminalId: string | null;
		sessionId: string | null;
	},
): ForkBotChatState | null {
	const { workspaceId, terminalId, sessionId } = work;
	if (!workspaceId || !terminalId) return null;
	const runtime = ctx.runtime.chat?.();
	const row =
		runtime && forkFlowSession(runtime, { workspaceId, terminalId, sessionId });
	return runtime && row ? describe(runtime, row) : null;
}

export interface ForkBotTurn {
	status: "running" | "completed" | "failed" | "interrupted";
	error: TurnError | null;
	startedAt: number;
	endedAt: number | null;
}

function readChat(ctx: ForkBotChatCtx, sessionId: string) {
	const result = ctx.runtime.chat?.().commands.getOutline({ sessionId });
	if (!result?.ok) return null;
	const { session, turns, items } = result.outline;
	const messages = items.flatMap(({ item, turnId }) =>
		item.parentItemId
			? []
			: item.kind === "agent_message"
				? [{ by: "You", text: String(item.text ?? ""), turnId }]
				: item.kind === "user_message"
					? [
							{
								by: "Received",
								text: (item.content as { type: string; text?: string }[])
									.map((part) =>
										part.type === "text" ? (part.text ?? "") : "",
									)
									.join("\n"),
								turnId,
							},
						]
					: [],
	);
	const problems = items.flatMap(({ item }) =>
		item.kind === "notice" && item.noticeKind === "error"
			? [{ text: String(item.text ?? ""), at: item.startedAtMs }]
			: [],
	);
	const workedTurns = new Set(
		items
			.filter(({ item }) => !["user_message", "notice"].includes(item.kind))
			.map(({ turnId }) => turnId),
	);
	return { session, turns, messages, problems, workedTurns };
}

export interface ForkBotChatEnd {
	/** The newest turn of the chat. */
	turn: ForkBotTurn | null;
	/** In that turn the agent wrote, thought or used a tool. */
	worked: boolean;
	/** The last thing the agent wrote. */
	reply: string | null;
	/** The last error of the chat itself, such as an agent that cannot start. */
	problem: { text: string; at: number } | null;
}

type Chat = NonNullable<ReturnType<typeof readChat>>;

const turnOf = (turn: Chat["turns"][number]): ForkBotTurn => ({
	status: turn.status,
	error: turn.error ?? null,
	startedAt: turn.startedAtMs,
	endedAt: turn.completedAtMs ?? null,
});

const lastReply = (messages: Chat["messages"]): string | null =>
	messages
		.filter((message) => message.by === "You" && message.text.trim())
		.at(-1)
		?.text.trim() ?? null;

export function forkReadChatEnd(
	ctx: ForkBotChatCtx,
	sessionId: string,
): ForkBotChatEnd {
	const chat = readChat(ctx, sessionId);
	const turn = chat?.turns.reduce<Chat["turns"][number] | null>(
		(last, next) => (last && last.startedAtMs > next.startedAtMs ? last : next),
		null,
	);
	return {
		turn: turn ? turnOf(turn) : null,
		worked: !!turn && !!chat?.workedTurns.has(turn.id),
		reply: lastReply(chat?.messages ?? []),
		problem: chat?.problems.at(-1) ?? null,
	};
}

/**
 * The first turn since `since`, with what the agent wrote in it, when it ended
 * well. Messages of the user can come after it. A turn that a closed app cut
 * off goes on in the next one.
 */
export function forkReadFirstAnswer(
	ctx: ForkBotChatCtx,
	sessionId: string,
	since: number,
): { turn: ForkBotTurn; reply: string | null } | null {
	const chat = readChat(ctx, sessionId);
	const turn = chat?.turns
		.filter(
			(turn) =>
				turn.startedAtMs >= since && turn.error?.kind !== "host_stopped",
		)
		.sort((a, b) => a.startedAtMs - b.startedAtMs)[0];
	return chat && turn?.status === "completed"
		? {
				turn: turnOf(turn),
				reply: lastReply(
					chat.messages.filter((message) => message.turnId === turn.id),
				),
			}
		: null;
}

/** The end of a conversation, or "" when the agent never wrote anything. */
export function forkChatTail(ctx: ForkBotChatCtx, sessionId: string): string {
	const messages = readChat(ctx, sessionId)?.messages ?? [];
	if (!messages.some(({ by, text }) => by === "You" && text.trim())) return "";
	const kept: string[] = [];
	let left = HANDOVER_CHARS;
	for (const { by, text } of [...messages].reverse()) {
		if (!text.trim()) continue;
		const line = `${by}: ${forkWithoutOutsideText(text.trim())}`;
		if (line.length > left) {
			if (kept.length === 0) kept.push(line.slice(0, left));
			break;
		}
		kept.unshift(line);
		left -= line.length;
	}
	return kept.join("\n\n");
}

/** The permission mode the user chose in a chat, for the chat after it. */
export function forkChatMode(
	ctx: ForkBotChatCtx,
	sessionId: string,
): ForkBotChatMode | null {
	const session = readChat(ctx, sessionId)?.session;
	const mode = session && sessionSelections(session).modeId;
	return mode ? { harness: session.harness, mode } : null;
}

export interface ForkBotChatMode {
	harness: string;
	mode: string;
}

/** Opens a chat of a bot, or null when nothing was saved to start it from. */
export async function forkOpenBotChat(
	ctx: ForkBotChatCtx,
	chat: Pick<ForkBotChatState, "sessionId" | "terminalId">,
) {
	const session = ctx.runtime
		.chat?.()
		.commands.getSession({ sessionId: chat.sessionId }).session;
	return session
		? forkOpenChat(ctx, session, chat.terminalId ?? undefined)
		: null;
}

/** Lets a chat go on by itself when its usage limit ends, unless the user said no. */
export function forkResumeAtReset(
	ctx: ForkBotChatCtx,
	sessionId: string,
): void {
	const runtime = ctx.runtime.chat?.();
	const limit = runtime?.live.get(sessionId)?.state.usageLimit;
	if (!limit?.resetsAtMs || limit.resumeAtReset !== undefined) return;
	runtime?.commands.respondToUsageLimit({
		commandId: randomUUID(),
		sessionId,
		action: "resume_at_reset",
	});
}

/** Closes a chat that a new one replaces. Its text stays in the history. */
export async function forkCloseChat(
	ctx: ForkBotChatCtx,
	sessionId: string,
): Promise<void> {
	await ctx.runtime
		.chat?.()
		.commands.closeSession({ sessionId, userClosed: true });
}
