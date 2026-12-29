import type { ChatTransport } from "@superset/chat/client";
import { forkWaitingPrompts } from "../../../../utils/forkWaitingPrompts";

/**
 * True when a switch changes more than the agent: work stops or queued messages
 * move. A chat that cannot be read also asks.
 */
export async function forkSwitchMustAsk({
	transport,
	sessionId,
	backgroundWork,
}: {
	transport: Pick<ChatTransport, "getQueue" | "getSession">;
	sessionId: string | null;
	backgroundWork: boolean;
}): Promise<boolean> {
	if (backgroundWork) return true;
	if (!sessionId) return false;
	try {
		const [{ session }, waiting] = await Promise.all([
			transport.getSession({ sessionId }),
			forkWaitingPrompts(transport, sessionId),
		]);
		return (
			session?.status === "running" ||
			session?.status === "awaiting_input" ||
			waiting.length > 0
		);
	} catch {
		return true;
	}
}
