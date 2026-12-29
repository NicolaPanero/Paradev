import { expect, test } from "bun:test";
import { setPendingUltracode, takePendingUltracode } from "./pendingUltracode";

const listed = [
	{
		id: "ultracode",
		label: "Ultracode",
		currentValue: "off",
		options: [
			{ id: "on", label: "On" },
			{ id: "off", label: "Off" },
		],
	},
];

const otherModel = [
	{ id: "model", label: "Model", currentValue: "haiku", options: [] },
];

test("a new chat turns ultracode on once, when it lists the option", () => {
	setPendingUltracode("terminal-1");
	expect(takePendingUltracode("terminal-1", [])).toBeNull();
	expect(takePendingUltracode("terminal-1", otherModel)).toBeNull();
	expect(takePendingUltracode("terminal-2", listed)).toBeNull();
	expect(takePendingUltracode("terminal-1", listed)).toEqual({
		configId: "ultracode",
		value: "on",
	});
	expect(takePendingUltracode("terminal-1", listed)).toBeNull();
});
