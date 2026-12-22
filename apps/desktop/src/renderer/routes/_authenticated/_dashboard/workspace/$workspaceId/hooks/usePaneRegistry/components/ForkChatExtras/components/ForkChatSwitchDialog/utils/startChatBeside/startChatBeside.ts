import type { ChatTransport } from "@superset/chat/client";

type CreateInput = Parameters<ChatTransport["createSession"]>[0];

const POLL_MS = 500;
const START_LIMIT_MS = 120_000;

/**
 * Starts a chat and returns its id once its agent runs. A chat that does not
 * start is closed again, so the chat it was meant to replace stays the only one.
 */
export async function startChatBeside(
	transport: Pick<
		ChatTransport,
		"createSession" | "getSession" | "closeSession"
	>,
	input: CreateInput,
	{ pollMs = POLL_MS, limitMs = START_LIMIT_MS } = {},
): Promise<string> {
	const { sessionId } = await transport.createSession(input);
	try {
		const deadline = Date.now() + limitMs;
		while (true) {
			const stored = await transport.getSession({ sessionId });
			const status = stored.session?.status;
			if (stored.live && status && status !== "starting" && status !== "dead")
				return sessionId;
			if (status === "dead") throw new Error("chat_start_failed");
			if (Date.now() >= deadline) throw new Error("chat_start_timeout");
			await new Promise((resolve) => setTimeout(resolve, pollMs));
		}
	} catch (error) {
		await transport.closeSession({ sessionId }).catch(() => undefined);
		throw error;
	}
}
