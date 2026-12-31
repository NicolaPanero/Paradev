export { forkModelResetChange as pendingModelResetChange } from "@superset/shared/fork-chat-model";

/**
 * Chats switched without a picked model, with the models of the source agent. A
 * resumed transcript can carry one of them, which the new agent cannot run.
 */
const pending = new Map<string, readonly string[]>();

export function setPendingModelReset(
	terminalId: string,
	sourceModels: readonly string[] = [],
): void {
	pending.set(terminalId, sourceModels);
}

export function peekPendingModelReset(
	terminalId: string,
): readonly string[] | undefined {
	return pending.get(terminalId);
}

export function clearPendingModelReset(terminalId: string): void {
	pending.delete(terminalId);
}
