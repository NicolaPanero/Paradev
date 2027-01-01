import { getAgentModelSupport } from "./agent-models";

interface ChatOption {
	id: string;
	category?: string | null;
	currentValue?: string | null;
	options: readonly { id: string; label: string }[];
}

/** The runtime runs this alias but does not list it. */
const RUNTIME_DEFAULT_ALIAS = "default";

function needsReset(
	option: ChatOption,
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

/**
 * The model to set when a chat names one that its agent cannot run: a chat
 * copied from another agent carries the model of that agent.
 */
export function forkModelResetChange(
	configOptions: readonly ChatOption[],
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
