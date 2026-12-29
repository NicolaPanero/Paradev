import { randomUUID } from "node:crypto";
import type { ChatRuntime } from "@superset/chat-runtime";
import {
	conversationChat,
	requireSessionWorkspace,
	restartStoppedChat,
} from "../trpc/router/sessions/session-service";
import type { HostServiceContext } from "../types";
import type { ForkFlowChat } from "./fork-flow-runs";
import type { ForkFlowChatState } from "./fork-flow-steps";

type Ctx = Pick<HostServiceContext, "db" | "runtime" | "terminalAgentStore">;
type FlowChat = ForkFlowChat & { workspaceId: string };

const PAGE = 500;
const PAGES = 20;

function runtimeOf(ctx: Ctx): ChatRuntime | undefined {
	return ctx.runtime.chat?.();
}

/** The chat that carries on the conversation of a terminal, also after a restart. */
export function forkFlowSession(runtime: ChatRuntime, chat: FlowChat) {
	const own = runtime.sessions
		.listByScope(chat.workspaceId)
		.filter(
			(row) =>
				row.launchTerminalId === chat.terminalId ||
				row.sessionId === chat.sessionId,
		);
	const row = own.find((candidate) => !candidate.closedAt) ?? own[0];
	const stored = row
		? runtime.commands.getSession({ sessionId: row.sessionId }).session
		: null;
	return stored ? conversationChat(runtime, stored) : null;
}

/** What the agent of a flow wrote since the prompt that contains `code`. */
export function forkReadFlowChat(
	ctx: Ctx,
	chat: FlowChat,
	code: string,
): ForkFlowChatState {
	const runtime = runtimeOf(ctx);
	const session = runtime && forkFlowSession(runtime, chat);
	if (!runtime || !session) return { messages: [], busy: false, error: null };
	const { sessionId } = session;
	const messages = new Map<string, string>();
	let error: string | null = null;
	let ended = false;
	let before: Parameters<typeof runtime.commands.getItems>[0]["before"];
	pages: for (let page = 0; page < PAGES; page++) {
		const result = runtime.commands.getItems({
			sessionId,
			limit: PAGE,
			before,
		});
		if (!result.ok) break;
		for (const { event } of [...result.envelopes].reverse()) {
			if (event.type === "turn") {
				if (!ended && event.turn.status === "failed")
					error = event.turn.error?.message ?? null;
				ended = true;
				continue;
			}
			if (event.type !== "item") continue;
			const { item } = event;
			if (item.kind === "agent_message") {
				if (!item.parentItemId && !messages.has(item.id))
					messages.set(item.id, String(item.text ?? ""));
			} else if (
				code &&
				item.kind === "user_message" &&
				JSON.stringify(item.content ?? "").includes(code)
			)
				break pages;
		}
		if (!result.nextBefore) break;
		before = result.nextBefore;
	}
	const live = runtime.live.get(sessionId);
	const state = live?.state;
	return {
		messages: [...messages.values()].reverse(),
		error,
		busy:
			!!live &&
			!!state &&
			(["starting", "running", "awaiting_input"].includes(state.status) ||
				live.queuedCount > 0 ||
				(state.status !== "dead" && !!state.backgroundTasks?.length)),
	};
}

/**
 * Finds the chat of an earlier step and starts it again when it stopped.
 * Returns null when it cannot go on, and a new chat has to take its place.
 */
export async function forkOpenFlowChat(
	ctx: Ctx,
	chat: FlowChat,
): Promise<{
	terminalId: string;
	sessionId: string;
	send: (text: string) => void;
} | null> {
	const runtime = runtimeOf(ctx);
	const session = runtime && forkFlowSession(runtime, chat);
	if (!runtime || !session) return null;
	return forkOpenChat(ctx, session, chat.terminalId);
}

/** Opens this chat, or starts it again when it stopped. */
export async function forkOpenChat(
	ctx: Ctx,
	session: Parameters<typeof restartStoppedChat>[1],
	terminalId?: string,
): Promise<{
	terminalId: string;
	sessionId: string;
	send: (text: string) => void;
} | null> {
	const runtime = runtimeOf(ctx);
	if (!runtime) return null;
	const live = runtime.live.get(session.sessionId);
	const open =
		live && live.state.status !== "dead"
			? {
					sessionId: session.sessionId,
					terminalId: live.terminalId ?? session.sessionId,
				}
			: await restartStoppedChat(ctx, session, terminalId);
	if (!open) return null;
	requireSessionWorkspace(ctx, session.scopeId);
	return {
		...open,
		send: (text) => {
			runtime.commands.prompt({
				commandId: randomUUID(),
				sessionId: open.sessionId,
				clientId: randomUUID(),
				content: [{ type: "text", text }],
			});
		},
	};
}

/** Stops what the agent of a flow does now. Its chat stays. */
export function forkInterruptFlowChat(ctx: Ctx, terminalId: string): void {
	const sessionId = ctx.terminalAgentStore.getChat(terminalId)?.chatSessionId;
	const runtime = runtimeOf(ctx);
	const live = sessionId ? runtime?.live.get(sessionId) : undefined;
	if (!runtime || !sessionId || live?.turn?.status !== "running") return;
	try {
		runtime.commands.cancelTurn({
			commandId: randomUUID(),
			sessionId,
			turnId: live.turn.id,
			pauseQueue: true,
		});
	} catch (error) {
		console.warn("[fork-flows] could not stop the agent", error);
	}
}
