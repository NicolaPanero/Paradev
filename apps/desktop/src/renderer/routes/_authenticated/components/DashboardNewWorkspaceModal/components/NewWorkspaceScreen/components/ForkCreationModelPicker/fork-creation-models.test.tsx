import { expect, mock, test } from "bun:test";
import type { useForkModelCatalog } from "renderer/hooks/useForkModelCatalog";
import { forkCatalogSelection } from "renderer/lib/fork-model-options";
import { fireEvent, flush, render } from "renderer/test-utils/fork-ui";
import { ForkCreationModelPicker } from "./ForkCreationModelPicker";

test("creation offers and launches the agent's discovered models instead of the static registry", async () => {
	const onModelChange = mock();
	const catalog: ReturnType<typeof useForkModelCatalog> = {
		models: [
			{ id: "auto", label: "Auto" },
			{ id: "gemini-4-argon", label: "Gemini 4 Argon" },
		],
		efforts: [],
		configOptions: [],
		isFetching: false,
		isError: false,
		isSuccess: true,
		refetch: async () => {
			throw new Error("Unexpected refresh");
		},
	};
	const view = render(
		<ForkCreationModelPicker
			agents={[{ id: "cursor", label: "Cursor", presetId: "cursor-agent" }]}
			selectedAgent="cursor"
			onSelectAgent={() => {}}
			selection={forkCatalogSelection({
				presetId: "cursor-agent",
				catalog,
				model: "auto",
				effort: null,
			})}
			onModelChange={onModelChange}
			onEffortChange={() => {}}
			catalog={catalog}
		/>,
	);
	fireEvent.keyDown(view.getByRole("button", { name: /Auto/ }), {
		key: "ArrowDown",
		code: "ArrowDown",
	});
	await flush();
	expect(view.queryByRole("menuitem", { name: /Composer/ })).toBeNull();
	fireEvent.click(view.getByRole("menuitem", { name: /Gemini 4 Argon/ }));
	await flush();
	expect(onModelChange).toHaveBeenCalledWith("gemini-4-argon");
});

test("creation offers ultracode only when the picked model lists it", async () => {
	const onChange = mock();
	const catalog = (offered: boolean) => ({
		models: [{ id: "opus", label: "Opus" }],
		efforts: [],
		configOptions: offered
			? [
					{
						id: "ultracode",
						label: "Ultracode",
						currentValue: "off",
						options: [
							{ id: "on", label: "On" },
							{ id: "off", label: "Off" },
						],
					},
				]
			: [],
		isFetching: false,
		isError: false,
	});
	const picker = (offered: boolean) => (
		<ForkCreationModelPicker
			agents={[{ id: "claude", label: "Claude", presetId: "claude" }]}
			selectedAgent="claude"
			onSelectAgent={() => {}}
			selection={forkCatalogSelection({
				presetId: "claude",
				catalog: catalog(offered),
				model: "opus",
				effort: null,
			})}
			onModelChange={() => {}}
			onEffortChange={() => {}}
			catalog={catalog(offered)}
			ultracode={{ on: false, onChange }}
		/>
	);
	const view = render(picker(true));
	fireEvent.keyDown(view.getByRole("button", { name: /Opus/ }), {
		key: "ArrowDown",
		code: "ArrowDown",
	});
	await flush();
	fireEvent.click(view.getByRole("switch", { name: /Ultracode/ }));
	expect(onChange).toHaveBeenCalledWith(true);
	view.rerender(picker(false));
	expect(view.queryByRole("switch")).toBeNull();
});
