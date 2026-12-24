import { ultracodeOption } from "@superset/chat/core";
import type { SessionConfigOption } from "@superset/chat/protocol";

const pending = new Set<string>();

/** The chat lists its options only once its agent runs, so the choice waits here. */
export function setPendingUltracode(terminalId: string): void {
	pending.add(terminalId);
}

/**
 * The change to send, once. The choice waits until the chat lists ultracode:
 * the first options can be those of another model.
 */
export function takePendingUltracode(
	terminalId: string,
	configOptions: SessionConfigOption[],
): { configId: string; value: string } | null {
	const option = pending.has(terminalId) && ultracodeOption(configOptions);
	if (!option) return null;
	pending.delete(terminalId);
	return option.currentValue === "on"
		? null
		: { configId: option.id, value: "on" };
}
