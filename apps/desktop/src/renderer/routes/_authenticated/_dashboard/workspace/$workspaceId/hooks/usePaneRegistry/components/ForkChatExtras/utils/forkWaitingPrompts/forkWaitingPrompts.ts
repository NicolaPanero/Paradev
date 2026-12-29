import type { ChatTransport } from "@superset/chat/client";
import type { UserContent } from "@superset/chat/protocol";

/** The queued messages of a chat, as the user sent them. The host drops them when the chat closes. */
export async function forkWaitingPrompts(
	transport: Pick<ChatTransport, "getQueue">,
	sessionId: string | null | undefined,
): Promise<UserContent[][]> {
	if (!sessionId) return [];
	const { prompts } = await transport.getQueue({ sessionId });
	return prompts.map((prompt) => prompt.fullContent ?? prompt.content);
}
