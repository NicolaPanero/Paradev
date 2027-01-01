import { useLingui } from "@lingui/react/macro";
import { ultracodeOption } from "@superset/chat/core";
import {
	CURSOR_CONTEXT_ID,
	cursorModelWithContext,
} from "@superset/shared/fork-cursor-context";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useIsDarkTheme } from "renderer/assets/app-icons/preset-icons";
import type { AgentSelectAgent } from "renderer/components/AgentSelect";
import {
	ForkAutoCompactMenu,
	type ForkAutoCompactTarget,
} from "renderer/components/ForkAutoCompactMenu";
import { ForkModelCatalogStatus } from "renderer/components/ForkModelCatalogStatus";
import {
	ForkUltracodeMark,
	ForkUltracodeToggle,
} from "renderer/components/ForkUltracodeToggle";
import type { useForkModelCatalog } from "renderer/hooks/useForkModelCatalog";
import {
	agentChoices,
	agentLaunchPreset,
	cursorContextOption,
	type ForkLaunchSelection,
	pickedLaunchModel,
} from "renderer/lib/fork-model-options";
import {
	type AgentSwitcher,
	ModelPicker,
} from "renderer/routes/_authenticated/components/AgentComposer/components/ModelPicker";
import type { AgentChoice } from "renderer/routes/_authenticated/components/AgentComposer/components/ModelPicker/types";
import {
	MENU_PANEL_CLASS,
	MENU_ROW_CLASS,
} from "renderer/routes/_authenticated/components/AgentComposer/constants";
import {
	LAUNCH_EFFORT_OPTION_ID,
	launchConfigOptions,
} from "../../utils/launchConfigOptions";

const NO_AGENT = "none";

export function ForkCreationModelPicker({
	agents,
	catalog,
	runtimeChoices,
	selectedAgent,
	onSelectAgent,
	selection,
	onModelChange,
	onEffortChange,
	renderAccountItem,
	fullWidth,
	autoCompact,
	ultracode,
}: {
	agents: AgentSelectAgent[];
	catalog: Pick<
		ReturnType<typeof useForkModelCatalog>,
		"configOptions" | "supportsCursorContext" | "isFetching" | "isError"
	> & { refetch?: () => void };
	runtimeChoices?: readonly AgentChoice[];
	selectedAgent: string;
	onSelectAgent: (agentId: string) => void;
	selection: ForkLaunchSelection;
	onModelChange: (model: string) => void;
	onEffortChange: (effort: string) => void;
	renderAccountItem?: (
		rowClassName: string,
		panelClassName: string,
	) => ReactNode;
	fullWidth?: boolean;
	autoCompact?: Omit<ForkAutoCompactTarget, "agent" | "model">;
	/** Left out where the agent does not open as a chat. */
	ultracode?: { on: boolean; onChange: (on: boolean) => void };
}) {
	const { t } = useLingui();
	const { modelId: selectedModel, models } = selection;
	const isDark = useIsDarkTheme();
	const [open, setOpen] = useState(false);
	const choices = useMemo(
		() =>
			agentChoices(
				agents.filter((agent) => !agent.disabled || agent.id === selectedAgent),
				isDark,
				{ [selectedAgent]: models ?? [] },
			).map((choice) => {
				const runtime = runtimeChoices?.find(
					(entry) => entry.presetId === choice.presetId,
				);
				return runtime?.catalogKey
					? {
							...choice,
							models:
								choice.presetId === selectedAgent
									? choice.models
									: runtime.models,
							loading: runtime.loading,
							onLoad: runtime.onLoad,
							catalogKey: runtime.catalogKey,
						}
					: choice;
			}),
		[agents, isDark, selectedAgent, models, runtimeChoices],
	);
	const current = agents.find((agent) => agent.id === selectedAgent);
	const ultracodeLabel =
		ultracode && ultracodeOption(catalog.configOptions)?.label;
	const cursor = current && agentLaunchPreset(current) === "cursor-agent";
	const context =
		cursor && catalog.supportsCursorContext
			? cursorContextOption(
					catalog.configOptions,
					selectedModel,
					t({ message: "Context window" }),
				)
			: undefined;
	const configOptions = useMemo(
		() =>
			launchConfigOptions(selection, {
				model: t({ message: "Model" }),
				effort: t({ message: "Effort" }),
				traits: {
					fast: t({ message: "Fast" }),
					thinking: t({ message: "Thinking" }),
				},
				on: t({ message: "On" }),
				off: t({ message: "Off" }),
			}),
		[selection, t],
	);

	// The model preference is stored per agent, so a model picked from another
	// agent's tab applies once that agent is selected.
	const pendingModel = useRef<{ agentId: string; model: string } | null>(null);
	useEffect(() => {
		const pending = pendingModel.current;
		if (!pending || pending.agentId !== selectedAgent) return;
		pendingModel.current = null;
		onModelChange(pending.model);
	}, [selectedAgent, onModelChange]);

	const agentSwitcher: AgentSwitcher = {
		currentPresetId: current?.id ?? NO_AGENT,
		agents: choices,
		onSwitch: (agentId, model) => {
			pendingModel.current = { agentId, model: model.id };
			onSelectAgent(agentId);
		},
		onBrowse: (agentId) => {
			if (!agents.some((agent) => agent.id === agentId)) return;
			pendingModel.current = null;
			onSelectAgent(agentId);
		},
	};

	return (
		<ModelPicker
			fullWidth={fullWidth}
			agentSwitcher={agentSwitcher}
			configOptions={context ? [...configOptions, context] : configOptions}
			keepOpenOnPick={cursor === true}
			emptyLabel={t({ message: "No agent" })}
			open={open}
			onOpenChange={setOpen}
			settingsExtra={
				open &&
				selectedAgent !== NO_AGENT &&
				(ultracodeLabel || autoCompact?.hostUrl) ? (
					<>
						{ultracode && ultracodeLabel && (
							<ForkUltracodeToggle label={ultracodeLabel} {...ultracode} />
						)}
						{autoCompact?.hostUrl && (
							<ForkAutoCompactMenu
								key={selectedAgent}
								target={{
									...autoCompact,
									agent: selectedAgent,
									model: selectedModel,
								}}
							/>
						)}
					</>
				) : undefined
			}
			pillExtra={
				ultracode?.on && ultracodeLabel ? (
					<ForkUltracodeMark label={ultracodeLabel} />
				) : undefined
			}
			onSelect={(configId, value) => {
				if (context && selectedModel && configId === CURSOR_CONTEXT_ID)
					onModelChange(cursorModelWithContext(selectedModel, value));
				const model = pickedLaunchModel(selection, configId, value);
				if (model) onModelChange(model);
				if (configId === LAUNCH_EFFORT_OPTION_ID) onEffortChange(value);
			}}
			footer={
				<div className="flex flex-col gap-px border-t p-1 empty:hidden">
					{selectedAgent !== NO_AGENT && catalog.refetch && (
						<ForkModelCatalogStatus
							loading={catalog.isFetching}
							error={catalog.isError}
							refresh={catalog.refetch}
						/>
					)}
					{renderAccountItem?.(MENU_ROW_CLASS, MENU_PANEL_CLASS)}
				</div>
			}
		/>
	);
}
