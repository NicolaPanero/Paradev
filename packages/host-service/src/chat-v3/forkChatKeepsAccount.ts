import type { HostDb } from "../db";
import { readRecovery } from "./forkQuotaRecoveryStore";

export const chatAccountKey = (
	agent: "claude" | "codex",
	nativeSessionId: string,
) => `chat:${agent}:${nativeSessionId}`;

/** A chat with a saved account reopens on it, so a new default does not move it. */
export function forkChatKeepsAccount(
	db: HostDb,
	agent: "claude" | "codex",
	chat: { workspaceId: string; agentSessionId?: string | null },
): boolean {
	if (!chat.agentSessionId) return false;
	return (
		readRecovery(
			db,
			chat.workspaceId,
			chatAccountKey(agent, chat.agentSessionId),
		)?.hasSelection === true
	);
}
