import { afterEach, expect, mock, test } from "bun:test";
import type { SessionConfigOption } from "@superset/chat/protocol";
import type { ReactElement } from "react";
import {
	act,
	cleanup,
	fireEvent,
	flush,
	queryFixture,
	render,
} from "renderer/test-utils/fork-ui";
import type { TerminalPaneData } from "../../../../../../types";
import { ForkSessionModelPicker } from "./ForkSessionModelPicker";

afterEach(cleanup);
function renderPicker(element: ReactElement) {
	const fixture = queryFixture();
	for (const [agent, models, efforts] of [
		["codex", [{ id: "gpt-next-dynamic", label: "GPT Next Dynamic" }], []],
		[
			"grok",
			[{ id: "grok-4.7", label: "Grok 4.7" }],
			[
				{ id: "low", label: "Low" },
				{ id: "high", label: "High" },
				{ id: "xhigh", label: "xHigh" },
			],
		],
	] as const) {
		const configOptions = [
			{
				id: "model",
				label: "Model",
				category: "model",
				currentValue: models[0].id,
				options: models,
			},
			{
				id: "effort",
				label: "Effort",
				category: "thought_level",
				options: efforts,
			},
		];
		fixture.client.setQueryData(["fork-model-catalog", null, agent, null], {
			configOptions,
		});
	}
	return render(element, { wrapper: fixture.wrapper });
}

const configs = [
	{ id: "claude", label: "Claude", presetId: "claude" },
	{ id: "codex", label: "Codex", presetId: "codex" },
	{ id: "grok", label: "Grok", presetId: "grok" },
];
const data = {
	terminalId: "terminal-1",
	agentSurface: "acp",
	agent: { id: "claude", sessionId: "session-1" },
} as TerminalPaneData;
const live: SessionConfigOption[] = [
	{
		id: "model",
		label: "Model",
		category: "model",
		currentValue: "opus",
		options: [
			{ id: "opus", label: "Opus" },
			{ id: "sonnet", label: "Sonnet" },
		],
	},
];

function row(view: ReturnType<typeof render>, label: string) {
	const found = view
		.getAllByRole("menuitem")
		.find((item) => item.textContent?.startsWith(label));
	if (!found) throw new Error(`no row ${label}`);
	return found;
}

async function switchAndClose(
	view: ReturnType<typeof render>,
	button: "Switch" | "Options" = "Switch",
) {
	fireEvent.click(view.getByRole("menuitem", { name: button }));
	await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
	await flush();
}

async function openPicker(view: ReturnType<typeof render>) {
	fireEvent.keyDown(view.getByRole("button", { name: /Opus/ }), {
		key: "ArrowDown",
		code: "ArrowDown",
	});
	await flush();
}

test("another agent's model stays a draft until Switch moves the chat", async () => {
	const onSelect = mock();
	const onRequestSwitch = mock();
	const view = renderPicker(
		<ForkSessionModelPicker
			configs={configs}
			data={data}
			configOptions={live}
			onSelect={onSelect}
			onRequestSwitch={onRequestSwitch}
		/>,
	);
	await openPicker(view);
	fireEvent.click(view.getByLabelText("Codex"));
	await flush();
	const codexModel = { id: "gpt-next-dynamic", label: "GPT Next Dynamic" };
	if (!codexModel) throw new Error("Codex has no catalog model");
	fireEvent.click(row(view, codexModel.label));
	await flush();

	expect(view.queryByRole("menu")).not.toBeNull();
	expect(view.getByText(`Codex · ${codexModel.label}`)).toBeTruthy();
	expect(onSelect).not.toHaveBeenCalled();

	await switchAndClose(view);
	expect(onRequestSwitch).toHaveBeenCalledWith({
		configId: "codex",
		model: { id: codexModel.id, label: codexModel.label },
		effort: null,
		sourceModels: ["opus", "sonnet"],
		direct: true,
	});
});

test("Options opens the dialog instead of switching at once", async () => {
	const onRequestSwitch = mock();
	const view = renderPicker(
		<ForkSessionModelPicker
			configs={configs}
			data={data}
			configOptions={live}
			onRequestSwitch={onRequestSwitch}
		/>,
	);
	await openPicker(view);
	fireEvent.click(view.getByLabelText("Codex"));
	await flush();
	await switchAndClose(view, "Options");
	expect(onRequestSwitch.mock.calls[0]?.[0]).toMatchObject({
		configId: "codex",
		direct: false,
	});
});

test("the chat's own agent applies a model at once", async () => {
	const onSelect = mock();
	const view = renderPicker(
		<ForkSessionModelPicker
			configs={configs}
			data={data}
			configOptions={live}
			onSelect={onSelect}
			onRequestSwitch={() => {}}
		/>,
	);
	await openPicker(view);
	fireEvent.click(row(view, "Sonnet"));
	await flush();
	expect(onSelect).toHaveBeenCalledWith("model", "sonnet");
	expect(view.queryByRole("menuitem", { name: "Switch" })).toBeNull();
});

test("a browsed Grok tab offers the efforts of the picked model", async () => {
	const onRequestSwitch = mock();
	const view = renderPicker(
		<ForkSessionModelPicker
			configs={configs}
			data={data}
			configOptions={live}
			onRequestSwitch={onRequestSwitch}
		/>,
	);
	await openPicker(view);
	fireEvent.click(view.getByLabelText("Grok"));
	await flush();
	fireEvent.click(row(view, "Grok 4.7"));
	await flush();
	fireEvent.keyDown(view.getByRole("slider"), {
		key: "End",
	});
	await flush();
	expect(view.getByText("Grok · Grok 4.7 · xHigh")).toBeTruthy();
	await switchAndClose(view);
	expect(onRequestSwitch).toHaveBeenCalledWith({
		configId: "grok",
		model: { id: "grok-4.7", label: "Grok 4.7" },
		effort: { id: "xhigh", label: "xHigh" },
		sourceModels: ["opus", "sonnet"],
		direct: true,
	});
});

test("the switch is asked for only after the menu has closed", async () => {
	const menuOpenAtRequest: boolean[] = [];
	const view = renderPicker(
		<ForkSessionModelPicker
			configs={configs}
			data={data}
			configOptions={live}
			onRequestSwitch={() =>
				menuOpenAtRequest.push(view.queryByRole("menu") !== null)
			}
		/>,
	);
	await openPicker(view);
	fireEvent.click(view.getByLabelText("Codex"));
	await flush();
	await switchAndClose(view);
	expect(menuOpenAtRequest).toEqual([false]);
});

test("Cursor's native effort levels appear in the picker and reach the session", async () => {
	const onSelect = mock();
	const view = renderPicker(
		<ForkSessionModelPicker
			configs={[{ id: "cursor", label: "Cursor", presetId: "cursor-agent" }]}
			data={
				{
					...data,
					acpAgentConfigId: "cursor",
					agent: { id: "cursor-agent", sessionId: "session-cursor" },
				} as TerminalPaneData
			}
			configOptions={[
				{
					id: "model",
					label: "Model",
					category: "model",
					currentValue: "claude-opus-5-5",
					options: [{ id: "claude-opus-5-5", label: "Claude Opus 5.5" }],
				},
				{
					id: "effort",
					label: "Effort",
					category: "thought_level",
					currentValue: "medium",
					options: ["low", "medium", "high", "xhigh", "max"].map((id) => ({
						id,
						label: id,
					})),
				},
			]}
			onSelect={onSelect}
			onRequestSwitch={mock()}
		/>,
	);
	await openPicker(view);
	const slider = view.getByRole("slider");
	expect(slider.getAttribute("aria-valuemax")).toBe("4");
	fireEvent.keyDown(slider, { key: "End", code: "End" });
	await flush();
	expect(onSelect).toHaveBeenCalledWith("effort", "max");
});

test("Claude's ultracode is a switch of its own and marks the closed picker", async () => {
	const onSelect = mock();
	const ultracode = (currentValue: string): SessionConfigOption => ({
		id: "ultracode",
		label: "Ultracode",
		category: "model_config",
		currentValue,
		options: [
			{ id: "on", label: "On" },
			{ id: "off", label: "Off" },
		],
	});
	const picker = (currentValue: string) => (
		<ForkSessionModelPicker
			configs={configs}
			data={data}
			configOptions={[...live, ultracode(currentValue)]}
			onSelect={onSelect}
			onRequestSwitch={mock()}
		/>
	);
	const view = renderPicker(picker("off"));
	expect(view.queryByText("Ultracode")).toBeNull();
	await openPicker(view);
	expect(view.queryByRole("menuitem", { name: /Ultracode/ })).toBeNull();
	fireEvent.click(view.getByRole("switch", { name: /Ultracode/ }));
	expect(onSelect).toHaveBeenCalledWith("ultracode", "on");

	fireEvent.click(view.getByLabelText("Codex"));
	await flush();
	expect(view.queryByRole("switch")).toBeNull();
	fireEvent.keyDown(view.getByRole("menu"), { key: "Escape" });
	await flush();
	view.rerender(picker("on"));
	expect(view.getByRole("button", { name: /Ultracode/ })).toBeTruthy();
});
