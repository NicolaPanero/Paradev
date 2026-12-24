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

test("a new chat turns ultracode on once, when its options are listed", () => {
	setPendingUltracode("terminal-1");
	expect(takePendingUltracode("terminal-1", [])).toBeNull();
	expect(takePendingUltracode("terminal-2", listed)).toBeNull();
	expect(takePendingUltracode("terminal-1", listed)).toEqual({
		configId: "ultracode",
		value: "on",
	});
	expect(takePendingUltracode("terminal-1", listed)).toBeNull();
});
