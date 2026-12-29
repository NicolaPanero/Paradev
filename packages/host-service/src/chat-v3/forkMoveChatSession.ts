import { homedir } from "node:os";
import { join } from "node:path";
import { resolveAmbientCodexHome } from "@superset/agent-setup";
import type { HostDb } from "../db";
import { forkKeepsOwnHistory } from "../fork-bots/fork-bot-sandbox";
import {
	discoverClaudeProfiles,
	discoverCodexHomes,
} from "../trpc/router/usage/profiles";
import { moveClaudeSession } from "./forkMoveClaudeSession";
import { moveCodexSession } from "./forkMoveCodexSession";

export type SwitchableAgent = "claude" | "codex";

const defaults = {
	home: homedir,
	codexHome: resolveAmbientCodexHome,
	claudeDirs: async () =>
		(await discoverClaudeProfiles()).map((profile) => profile.configDir),
	codexDirs: async () =>
		(await discoverCodexHomes()).map((profile) => profile.home),
};

/**
 * Copies a chat's transcript to the login it moves to. `current` names the
 * login the chat runs on, which holds the newest copy. `empty`: no login holds
 * a transcript, so the chat never ran a turn.
 */
export async function forkMoveChatSession(
	{
		agent,
		sessionId,
		current,
		target,
	}: {
		agent: SwitchableAgent;
		sessionId: string;
		current: (string | null | undefined)[];
		target: string | null;
	},
	deps = defaults,
): Promise<{ moved: boolean; empty?: boolean }> {
	const home = deps.home();
	const systemDir =
		agent === "codex" ? deps.codexHome(home) : join(home, ".claude");
	const known = current.flatMap((selection) =>
		selection === undefined ? [] : [selection ?? systemDir],
	);
	const targetDir = target ?? systemDir;
	if (agent === "claude") {
		const result = await moveClaudeSession({
			sessionId,
			configDirs: [systemDir, ...known, ...(await deps.claudeDirs())],
			targetDir,
		});
		return !result.moved && result.reason === "session_not_found"
			? { moved: false, empty: true }
			: { moved: result.moved };
	}
	for (const sourceDir of new Set([
		...known,
		systemDir,
		...(await deps.codexDirs()),
	])) {
		try {
			return await moveCodexSession({ sessionId, sourceDir, targetDir });
		} catch (error) {
			if (
				(error as NodeJS.ErrnoException).code !== "ENOENT" &&
				(error as Error).message !== "session_not_found"
			)
				throw error;
		}
	}
	return { moved: false, empty: true };
}

/** A protected bot keeps the history of its chats in its own home, for every account. */
export async function forkMoveWorkspaceChat(
	db: HostDb,
	workspaceId: string | undefined,
	chat: Parameters<typeof forkMoveChatSession>[0],
): ReturnType<typeof forkMoveChatSession> {
	return workspaceId && forkKeepsOwnHistory(db, workspaceId)
		? { moved: false }
		: forkMoveChatSession(chat);
}
