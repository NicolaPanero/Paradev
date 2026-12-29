import { expect, test } from "bun:test";
import {
	catalogModelSelection,
	forkCatalogSelection,
} from "./fork-model-options";

type Catalog = Parameters<typeof forkCatalogSelection>[0]["catalog"];

const claude = (extra: Partial<Catalog> = {}): Catalog => ({
	models: [
		{ id: "default", label: "Default" },
		{ id: "opus", label: "Opus" },
		{ id: "sonnet", label: "Sonnet" },
	],
	efforts: [
		{ id: "low", label: "Low" },
		{ id: "high", label: "High" },
	],
	configOptions: [
		{
			id: "model",
			label: "Model",
			category: "model",
			currentValue: "sonnet",
			options: [],
		},
	],
	...extra,
});

test("a launch always names a concrete model and effort", () => {
	const selection = forkCatalogSelection({
		presetId: "claude",
		catalog: claude(),
		model: null,
		effort: null,
	});
	expect(selection.models?.map((model) => model.id)).toEqual([
		"opus",
		"sonnet",
	]);
	expect(selection.modelId).toBe("opus");
	expect(selection.launchModel).toBe("opus");
	expect(selection.launchEffort).toBeTruthy();
});

test("a saved choice wins while the account offers it", () => {
	const select = (model: string) =>
		forkCatalogSelection({
			presetId: "claude",
			catalog: claude(),
			model,
			effort: "low",
		}).launchModel;
	expect(select("sonnet")).toBe("sonnet");
	expect(select("retired")).toBe("opus");
});

test("a saved model launches as written when the catalog could not be read", () => {
	expect(
		forkCatalogSelection({
			presetId: "claude",
			catalog: { models: [], efforts: [], configOptions: [] },
			model: "claude-new-model",
			effort: null,
		}).launchModel,
	).toBe("claude-new-model");
});

test("a model that reports no effort launches without one", () => {
	const selection = forkCatalogSelection({
		presetId: "claude",
		catalog: claude({ efforts: [] }),
		model: "sonnet",
		effort: "high",
	});
	expect(selection.efforts).toEqual([]);
	expect(selection.launchEffort).toBeNull();
});

test("a saved Cursor window launches only when the host and model still offer it", () => {
	const models = [{ id: "opus", label: "Opus" }];
	const catalog = {
		models,
		supportsCursorContext: true,
		configOptions: [
			{
				id: "model",
				label: "Model",
				category: "model",
				currentValue: "opus",
				options: models,
			},
			{
				id: "context",
				label: "Context window",
				currentValue: "300k",
				options: [{ id: "1m", label: "1M" }],
			},
		],
	};
	expect(catalogModelSelection(catalog, "opus[context=1m]")).toBe(
		"opus[context=1m]",
	);
	expect(catalogModelSelection(catalog, "opus[context=2m]")).toBe("opus");
	expect(
		catalogModelSelection(
			{ ...catalog, supportsCursorContext: false },
			"opus[context=1m]",
		),
	).toBe("opus");
});
