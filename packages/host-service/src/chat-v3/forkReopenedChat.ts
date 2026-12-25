import { CONTINUE_PROMPT } from "@superset/chat/core";
import type { ChatRuntime } from "@superset/chat-runtime";
import type { ClosedChat } from "./resumeAfterUpdate";

/**
 * A bot, a flow or a command can start a cut-off chat again before the user
 * says "Resume". Then it goes on where it runs, with the messages that waited.
 */
export function forkResumeReopened(
	runtime: ChatRuntime,
	chat: ClosedChat,
): boolean {
	const live = runtime.live.get(chat.sessionId);
	if (!live || live.state.status === "dead") return false;
	const isUntouched = chat.interrupted && live.promptsSent === 0;
	const prompts = [
		...(isUntouched
			? [[{ type: "text" as const, text: CONTINUE_PROMPT }]]
			: []),
		...chat.prompts,
	];
	if (prompts.length > 0) live.promptOnceStarted(prompts, chat.pausedPrompts);
	else if (chat.pausedPrompts.length > 0)
		live.promptOnceStarted(chat.pausedPrompts);
	return true;
}
