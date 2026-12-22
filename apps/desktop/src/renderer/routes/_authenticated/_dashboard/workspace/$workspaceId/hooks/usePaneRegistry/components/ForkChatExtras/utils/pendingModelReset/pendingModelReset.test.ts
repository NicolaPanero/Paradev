import { expect, test } from "bun:test";
import type { SessionConfigOption } from "@superset/chat/protocol";
import { getAgentModelSupport } from "@superset/shared/agent-models";
import { pendingModelResetChange } from "./pendingModelReset";

const model = (currentValue: string): SessionConfigOption => ({
	id: "model",
	label: "Model",
	category: "model",
	currentValue,
	options: [
		{ id: "first", label: "First" },
		{ id: "opus", label: "Opus" },
	],
});

test("a source agent's model in a switched chat falls back to a model the new agent offers", () => {
	expect(pendingModelResetChange([model("gpt-5.5")])).toEqual({
		configId: "model",
		value: "first",
	});
	expect(pendingModelResetChange([model("opus")])).toBeNull();
	expect(pendingModelResetChange([])).toBeNull();
});

test("the provider's own default wins over the first model", () => {
	const preferred = getAgentModelSupport("claude")?.defaultModel ?? "";
	const option = model("gpt-5.5");
	option.options.push({ id: preferred, label: "Preferred" });
	expect(pendingModelResetChange([option], "claude")).toEqual({
		configId: "model",
		value: preferred,
	});
});

test("the runtime's default alias needs no reset although no option lists it", () => {
	expect(pendingModelResetChange([model("default")], "claude")).toBeNull();
});
