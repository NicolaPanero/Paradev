import { ultracodeOption } from "@superset/chat/core";
import type { SessionConfigOption } from "@superset/chat/protocol";

const pending = new Set<string>();

/** The chat lists its options only once its agent runs, so the choice waits here. */
export function setPendingUltracode(terminalId: string): void {
	pending.add(terminalId);
}

/** The change to send, once: null while the options are not listed or nothing is asked. */
export function takePendingUltracode(
	terminalId: string,
	configOptions: SessionConfigOption[],
): { configId: string; value: string } | null {
	if (!pending.has(terminalId) || configOptions.length === 0) return null;
	pending.delete(terminalId);
	const option = ultracodeOption(configOptions);
	return option && option.currentValue !== "on"
		? { configId: option.id, value: "on" }
		: null;
}
