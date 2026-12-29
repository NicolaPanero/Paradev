import type {
	SessionConfigOption,
	SessionState,
} from "../../protocol/envelope";

export const ULTRACODE_OPTION_ID = "ultracode";

export function ultracodeOption(
	options: readonly SessionConfigOption[] | null | undefined,
): SessionConfigOption | undefined {
	return options?.find(
		(option) =>
			option.id === ULTRACODE_OPTION_ID &&
			option.options.some((entry) => entry.id === "on") &&
			option.options.some((entry) => entry.id === "off"),
	);
}

export function sessionUltracode(session: SessionState): {
	ultracode?: string;
} {
	const value = ultracodeOption(session.configOptions)?.currentValue;
	return value ? { ultracode: value } : {};
}
