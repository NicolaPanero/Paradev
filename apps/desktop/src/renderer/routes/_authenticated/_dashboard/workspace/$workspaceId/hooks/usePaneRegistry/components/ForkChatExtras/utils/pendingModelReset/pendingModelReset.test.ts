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

test("Claude lists the source agent's model of a switched chat, which is reset too", () => {
	const listed = (id: string): SessionConfigOption => {
		const option = model(id);
		option.options.push({ id, label: id });
		return option;
	};
	const sourceModels = ["gpt-6.3-astra", "gpt-5.5"];
	expect(
		pendingModelResetChange([listed("gpt-5.5")], "claude", sourceModels),
	).toEqual({ configId: "model", value: "opus" });
	for (const own of [listed("gateway-model"), model("opus")])
		expect(pendingModelResetChange([own], "claude", sourceModels)).toBeNull();
	expect(pendingModelResetChange([listed("gpt-5.5")], "claude")).toBeNull();
});

test("the runtime's default alias gets a name only in a chat switched to Claude", () => {
	expect(pendingModelResetChange([model("default")], "claude")).toBeNull();
	expect(pendingModelResetChange([model("default")], "codex", [])).toBeNull();
	expect(pendingModelResetChange([model("default")], "claude", [])).toEqual({
		configId: "model",
		value: "opus",
	});
});
