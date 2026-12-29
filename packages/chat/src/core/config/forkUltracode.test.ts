import { expect, test } from "bun:test";
import type { SessionState } from "../../protocol/envelope";
import { ultracodeOption } from "./forkUltracode";
import { sessionSelections } from "./sessionSelections";

const toggle = (currentValue: string) => ({
	id: "ultracode",
	label: "Ultracode",
	category: "model_config",
	currentValue,
	options: [
		{ id: "on", label: "On" },
		{ id: "off", label: "Off" },
	],
});

test("a chat's selections carry its ultracode choice", () => {
	const session = { configOptions: [toggle("on")] } as unknown as SessionState;
	expect(sessionSelections(session)).toEqual({ ultracode: "on" });
	expect(
		sessionSelections({
			configOptions: [toggle("off")],
		} as unknown as SessionState),
	).toEqual({ ultracode: "off" });
});

test("a chat whose agent does not offer ultracode carries no choice", () => {
	expect(
		sessionSelections({ configOptions: [] } as unknown as SessionState),
	).toEqual({});
	expect(
		ultracodeOption([{ id: "ultracode", label: "Ultracode", options: [] }]),
	).toBeUndefined();
});
