import type { TurnFailureKind } from "@superset/chat/protocol";
import {
	type ForkBotChatCtx,
	type ForkBotChatState,
	type ForkBotTurn,
	forkReadChatEnd,
} from "./fork-bot-chat";
import type { ForkBotDeps } from "./fork-bot-deps";
import { AFTER_START_MS, NEW_TURN_MS } from "./fork-bot-limits";

export interface ForkBotTurnEnd {
	/**
	 * `passing`: a failure that can go away without the user. `blocked`: the
	 * agent cannot start or is not signed in, so any other turn fails too.
	 * `lost`: the turn was cut off, or never started.
	 */
	kind: "done" | "stopped" | "failed" | "passing" | "blocked" | "lost";
	cause: TurnFailureKind | null;
	turn: ForkBotTurn | null;
	reply: string | null;
	error: string | null;
}

const FAILURES: Partial<Record<TurnFailureKind, ForkBotTurnEnd["kind"]>> = {
	crashed: "passing",
	timeout: "passing",
	network: "passing",
	session_lost: "passing",
	usage_limit: "passing",
	context_too_long: "passing",
	auth: "blocked",
	model_unavailable: "blocked",
};

/** In the error of a turn: only the user can make the next one work. */
export const FORK_BLOCKED_TURN = { forkBlocked: true } as const;

/** How the turn that was asked for at `since` ended, or null while it goes on. */
export function forkBotTurnEnd(
	ctx: ForkBotChatCtx,
	clock: Pick<ForkBotDeps, "now" | "startedAt">,
	chat: ForkBotChatState | null,
	since: number,
): ForkBotTurnEnd | null {
	if (chat && chat.status !== "idle" && chat.status !== "stopped") return null;
	const { turn, worked, reply, problem } = chat
		? forkReadChatEnd(ctx, chat.sessionId)
		: { turn: null, worked: false, reply: null, problem: null };
	const cause = turn?.error?.kind ?? null;
	if (turn && turn.startedAt >= since) {
		const end = { cause, turn, reply, error: turn.error?.message ?? null };
		if (turn.status === "completed") return { ...end, kind: "done" };
		if (turn.status === "failed") {
			// An agent that cannot start fails its first turn, then its chat ends.
			const neverStarted =
				chat?.status === "stopped" &&
				!worked &&
				(cause ?? "unknown") === "unknown";
			return {
				...end,
				kind:
					turn.error?.forkBlocked || neverStarted
						? "blocked"
						: ((cause && FAILURES[cause]) ?? "failed"),
			};
		}
		if (turn.status === "interrupted" && cause !== "host_stopped")
			return { ...end, kind: "stopped" };
	} else if (chat?.status === "stopped" && problem && problem.at >= since)
		return {
			kind: "blocked",
			cause: null,
			turn: null,
			reply,
			error: problem.text,
		};
	const now = clock.now();
	if (now - since < NEW_TURN_MS || now - clock.startedAt < AFTER_START_MS)
		return null;
	return {
		kind: "lost",
		cause,
		turn,
		reply,
		error: "The turn was cut off before it ended.",
	};
}
