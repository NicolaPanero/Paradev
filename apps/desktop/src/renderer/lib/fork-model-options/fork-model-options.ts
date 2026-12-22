import type { SessionConfigOption } from "@superset/chat/protocol";
import {
	type AgentModelOption,
	getAgentModelSupport,
	type LaunchSelection,
	modelTraitsOf,
	pickModelVariant,
	resolveLaunchSelection,
} from "@superset/shared/agent-models";
import {
	CURSOR_CONTEXT_ID,
	splitCursorContext,
} from "@superset/shared/fork-cursor-context";
import { getPresetIcon } from "renderer/assets/app-icons/preset-icons";
import type { AgentSelectAgent } from "renderer/components/AgentSelect";
import {
	isLaunchTraitOption,
	LAUNCH_MODEL_OPTION_ID,
} from "renderer/routes/_authenticated/components/DashboardNewWorkspaceModal/components/NewWorkspaceScreen/utils/launchConfigOptions";

const RUNTIME_DEFAULT_ALIAS = "default";

function contextForModel(options: SessionConfigOption[], model: string) {
	return options.find((option) => option.category === "model")?.currentValue ===
		model
		? options.find((option) => option.id === CURSOR_CONTEXT_ID)
		: undefined;
}

export function cursorContextOption(
	options: SessionConfigOption[],
	model: string | null,
	label: string,
): SessionConfigOption | undefined {
	if (!model) return undefined;
	const selected = splitCursorContext(model);
	const option = contextForModel(options, selected.model);
	if (!option?.options.length) return undefined;
	const currentValue = option.options.some(
		(entry) => entry.id === selected.context,
	)
		? selected.context
		: option.currentValue;
	return { ...option, label, currentValue };
}

export function catalogModelSelection(
	catalog: {
		models: AgentModelOption[];
		configOptions: SessionConfigOption[];
		supportsCursorContext?: boolean;
	},
	selected: string | null,
) {
	if (!selected) return null;
	const { model, context } = splitCursorContext(selected);
	if (!catalog.models.some((option) => option.id === model)) return null;
	return context &&
		catalog.supportsCursorContext &&
		contextForModel(catalog.configOptions, model)?.options.some(
			(option) => option.id === context,
		)
		? selected
		: model;
}

export function agentLaunchPreset(agent: AgentSelectAgent) {
	return agent.launchPresetId ?? agent.presetId ?? agent.iconId ?? null;
}

export function agentChoices(
	agents: AgentSelectAgent[],
	isDark: boolean,
	catalogs?: Record<string, AgentModelOption[]>,
) {
	return agents.map((agent) => {
		const preset = agentLaunchPreset(agent);
		const iconId = agent.iconId ?? agent.presetId;
		return {
			presetId: agent.id,
			label: agent.label,
			icon: iconId ? getPresetIcon(iconId, isDark) : undefined,
			models: catalogs
				? (catalogs[agent.id] ?? [])
				: ((preset ? getAgentModelSupport(preset)?.models : undefined) ?? []),
		};
	});
}

/** The model whose settings the catalog must list for a launch. */
export function requestedCatalogModel(
	presetId: string | null | undefined,
	saved: string | null | undefined,
) {
	return (
		saved ??
		(presetId ? getAgentModelSupport(presetId)?.defaultModel : undefined) ??
		null
	);
}

export type ForkLaunchSelection = LaunchSelection & {
	/** The shown model, with the Cursor context window when one is picked. */
	modelId: string | null;
};

/** The model and effort a launch from an account's own catalog runs. */
export function forkCatalogSelection({
	presetId,
	catalog,
	model,
	effort,
}: {
	presetId: string | null;
	catalog: Parameters<typeof catalogModelSelection>[0] & {
		efforts: AgentModelOption[];
	};
	model: string | null;
	effort: string | null;
}): ForkLaunchSelection {
	const offered = catalog.models.filter(
		(option) => presetId !== "claude" || option.id !== RUNTIME_DEFAULT_ALIAS,
	);
	const listed = offered.length > 0;
	const picked = listed
		? catalogModelSelection({ ...catalog, models: offered }, model)
		: model;
	const reported = catalog.configOptions.find(
		(option) => option.category === "model",
	)?.currentValue;
	const running = offered.find((option) => option.id === reported);
	const selection = resolveLaunchSelection({
		presetId,
		saved: { model: picked && splitCursorContext(picked).model, effort },
		catalog: {
			models: offered.map((option) =>
				option.id === reported
					? { ...option, efforts: catalog.efforts }
					: option,
			),
			...(running ? { defaultModel: running } : {}),
			availability: listed ? "reported" : "unknown",
		},
	});
	const modelId = picked ?? selection.model?.id ?? null;
	if (
		selection.model &&
		selection.model.id === reported &&
		!catalog.efforts.length
	)
		return {
			...selection,
			modelId,
			efforts: [],
			effort: null,
			launchModel: modelId,
			launchEffort: null,
		};
	return {
		...selection,
		modelId,
		launchModel:
			selection.launchModel === selection.model?.id && selection.launchModel
				? modelId
				: selection.launchModel,
	};
}

/** The model to save for a pick in the launch picker, or null when the pick is not a model. */
export function pickedLaunchModel(
	{ models = [], model }: Pick<LaunchSelection, "models" | "model">,
	configId: string,
	value: string,
): string | null {
	if (configId === LAUNCH_MODEL_OPTION_ID)
		return model
			? pickModelVariant(models, value, {}, modelTraitsOf(models, model.id))
			: value;
	return model && isLaunchTraitOption(configId)
		? pickModelVariant(models, model.id, { [configId]: value === "on" })
		: null;
}
