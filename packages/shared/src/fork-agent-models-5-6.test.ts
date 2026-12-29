import { expect, test } from "bun:test";
import { buildAgentModelArgs, getAgentModelSupport } from "./agent-models";

test.each([
	["claude", "claude-opus-5-6"],
	["claude", "claude-sonnet-5-6"],
	["opencode", "anthropic/claude-opus-5-6"],
	["omp", "anthropic/claude-sonnet-5-6"],
])("%s offers and launches %s", (preset, model) => {
	expect(getAgentModelSupport(preset)?.models.map((m) => m.id)).toContain(
		model,
	);
	expect(buildAgentModelArgs(preset, model)).toEqual(["--model", model]);
});
