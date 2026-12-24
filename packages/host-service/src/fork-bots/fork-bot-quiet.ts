import type { HostServiceContext } from "../types";
import {
	forkBotCanWake,
	forkBotOfHome,
	forkBotRows,
	forkBotWorkRows,
	forkOpenBotQuestions,
	forkWritesNote,
} from "./fork-bot-store";

/** The line with which a bot ends a turn that the user does not need to hear about. */
export const FORK_BOT_QUIET = "Nothing to report.";

export function forkSaysNothing(reply: string | null | undefined): boolean {
	const last = reply?.trim().split("\n").at(-1) ?? "";
	return last.replace(/[^a-z]/gi, "").toLowerCase() === "nothingtoreport";
}

export interface ForkEndedChat {
	workspaceId: string;
	terminalId: string;
	lastReply?: string;
}

/**
 * Whether the end of a turn needs no notification: a bot has nothing to say or
 * asked a question that notifies by itself, or its agents report to the bot.
 * They report to the user while the bot cannot wake up.
 */
export function forkEndsQuietly(
	ctx: Pick<HostServiceContext, "db" | "organizationId">,
	chat: ForkEndedChat,
	now = Date.now(),
): boolean {
	const bot = forkBotOfHome(ctx, chat.workspaceId);
	if (bot)
		return (
			forkSaysNothing(chat.lastReply) ||
			forkWritesNote(bot) ||
			forkOpenBotQuestions(ctx, bot.id).some(
				(question) => question.createdAt > (bot.lastActiveAt ?? 0),
			)
		);
	return forkBotRows(ctx).some(
		(bot) =>
			forkBotCanWake(bot, now) &&
			forkBotWorkRows(ctx, bot.id, { open: true }).some(
				(work) =>
					work.workspaceId === chat.workspaceId &&
					work.terminalId === chat.terminalId,
			),
	);
}

let ofHost: ((chat: ForkEndedChat) => boolean) | null = null;

/** The chats ask this host, which knows its bots only while they run. */
export function forkSetQuietTurns(check: typeof ofHost): void {
	ofHost = check;
}

export function forkIsQuietTurn(chat: ForkEndedChat): boolean {
	try {
		return ofHost?.(chat) ?? false;
	} catch (error) {
		console.warn("[fork-bots] could not read the bot of a chat", error);
		return false;
	}
}
