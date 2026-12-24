import type { SessionConfigOption } from "@superset/chat/protocol";
import { getAgentModelSupport } from "@superset/shared/agent-models";

/** The runtime runs this alias but does not list it. */
const RUNTIME_DEFAULT_ALIAS = "default";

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

function needsReset(
	option: SessionConfigOption,
	presetId: string | null,
	sourceModels: readonly string[] | undefined,
): boolean {
	const current = option.options.find(
		(entry) => entry.id === option.currentValue,
	);
	const switchedToClaude = presetId === "claude" && sourceModels !== undefined;
	if (option.currentValue === RUNTIME_DEFAULT_ALIAS) return switchedToClaude;
	if (!current) return true;
	// Claude also lists the model of a resumed transcript, under its bare id.
	return (
		switchedToClaude &&
		current.label === current.id &&
		sourceModels.includes(current.id)
	);
}

/** The model to set when the session reports one that it cannot run or name. */
export function pendingModelResetChange(
	configOptions: SessionConfigOption[],
	presetId: string | null = null,
	sourceModels?: readonly string[],
): { configId: string; value: string } | null {
	const option = configOptions.find(
		(entry) => entry.category === "model" && entry.options.length > 0,
	);
	if (!option || !needsReset(option, presetId, sourceModels)) return null;
	const preferred = presetId
		? getAgentModelSupport(presetId)?.defaultModel
		: undefined;
	const own = option.options.filter(
		(entry) => entry.id !== option.currentValue,
	);
	const fallback = own.find((entry) => entry.id === preferred) ?? own[0];
	return fallback ? { configId: option.id, value: fallback.id } : null;
}
