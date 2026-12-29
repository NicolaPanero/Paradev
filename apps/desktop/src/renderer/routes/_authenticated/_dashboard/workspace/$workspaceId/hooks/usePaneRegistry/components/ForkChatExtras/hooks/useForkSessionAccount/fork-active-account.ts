import type { TerminalAgentBinding } from "renderer/hooks/host-service/useTerminalAgentBindings";

export function forkActiveAccount(
	provider: string | null,
	sessionId: string | null | undefined,
	binding: Pick<TerminalAgentBinding, "account" | "chatSessionId"> | undefined,
) {
	if (
		!sessionId ||
		binding?.chatSessionId !== sessionId ||
		binding.account?.agent !== provider
	)
		return;
	return binding.account;
}
