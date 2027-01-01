import { Trans, useLingui } from "@lingui/react/macro";
import { acpHarnessForPreset, ultracodeOption } from "@superset/chat/core";
import type { SessionConfigOption } from "@superset/chat/protocol";
import { resolveAgentLaunchPresetId } from "@superset/shared/agent-models";
import {
	CURSOR_CONTEXT_ID,
	cursorModelWithContext,
} from "@superset/shared/fork-cursor-context";
import { DropdownMenuItem } from "@superset/ui/dropdown-menu";
import { useMemo, useState } from "react";
import { useIsDarkTheme } from "renderer/assets/app-icons/preset-icons";
import { ForkAutoCompactMenu } from "renderer/components/ForkAutoCompactMenu";
import { ForkModelCatalogStatus } from "renderer/components/ForkModelCatalogStatus";
import {
	ForkUltracodeMark,
	ForkUltracodeToggle,
} from "renderer/components/ForkUltracodeToggle";
import { useForkCatalogAccount } from "renderer/hooks/useForkCatalogAccount";
import { useForkMenuDialog } from "renderer/hooks/useForkMenuDialog";
import { useForkModelCatalog } from "renderer/hooks/useForkModelCatalog";
import {
	agentChoices,
	cursorContextOption,
	forkCatalogSelection,
	pickedLaunchModel,
	requestedCatalogModel,
} from "renderer/lib/fork-model-options";
import {
	type AgentSwitcher,
	ModelPicker,
} from "renderer/routes/_authenticated/components/AgentComposer/components/ModelPicker";
import {
	LAUNCH_EFFORT_OPTION_ID,
	launchConfigOptions,
} from "renderer/routes/_authenticated/components/DashboardNewWorkspaceModal/components/NewWorkspaceScreen/utils/launchConfigOptions";
import type { TerminalPaneData } from "../../../../../../types";
import type { ForkSwitchRequest } from "../ForkChatSwitchDialog";

/**
 * The chat's model picker with every agent as a tab. The chat's own agent
 * applies at once; another agent's model and effort stay a draft until
 * Switch moves the chat, and closing the picker drops the draft.
 */
export interface ForkSessionAgentConfig {
	id: string;
	label: string;
	presetId: string;
	command?: string;
	iconId?: string | null;
}

export function ForkSessionModelPicker({
	hostUrl = null,
	workspaceId,
	accountSelection,
	configs,
	data,
	configOptions: reported,
	onSelect,
	onRequestSwitch,
}: {
	hostUrl?: string | null;
	workspaceId?: string;
	accountSelection?: string | null;
	configs: ForkSessionAgentConfig[];
	data: TerminalPaneData;
	configOptions: SessionConfigOption[];
	onSelect?: (configId: string, value: string) => void;
	onRequestSwitch: (request: ForkSwitchRequest) => void;
}) {
	const { t } = useLingui();
	const isDark = useIsDarkTheme();
	const menuDialog = useForkMenuDialog();
	const ultracode = ultracodeOption(reported);
	const configOptions = useMemo(
		() => reported.filter((option) => option !== ultracode),
		[reported, ultracode],
	);
	const chatConfigs = useMemo(
		() =>
			configs.filter((config) =>
				acpHarnessForPreset(
					resolveAgentLaunchPresetId(config.presetId, config.command ?? ""),
				),
			),
		[configs],
	);
	const realId =
		chatConfigs.find((config) => config.id === data.acpAgentConfigId)?.id ??
		chatConfigs.find((config) => config.presetId === data.agent?.id)?.id ??
		null;
	const [open, setOpen] = useState(false);
	const [viewed, setViewed] = useState<string | null>(null);
	const [draftModel, setDraftModel] = useState<string | null>(null);
	const [draftEffort, setDraftEffort] = useState<string | null>(null);
	const shown = viewed ?? realId;
	const browsing = shown !== null && shown !== realId;
	const viewedConfig = chatConfigs.find((config) => config.id === shown);
	const catalogAccount = useForkCatalogAccount(
		hostUrl,
		viewedConfig?.presetId ?? null,
		browsing,
	);
	const catalog = useForkModelCatalog({
		hostUrl,
		agent: viewedConfig?.id,
		workspaceId,
		accountSelection: catalogAccount.selection,
		model: requestedCatalogModel(viewedConfig?.presetId, draftModel),
		enabled:
			browsing &&
			!!workspaceId &&
			catalogAccount.ready &&
			!catalogAccount.blocked,
	});
	const draft = forkCatalogSelection({
		presetId: viewedConfig?.presetId ?? null,
		catalog,
		model: draftModel,
		effort: draftEffort,
	});
	const models = catalog.models;
	const context =
		viewedConfig?.presetId === "cursor-agent" && catalog.supportsCursorContext
			? cursorContextOption(
					catalog.configOptions,
					draft.modelId,
					t({ message: "Context window" }),
				)
			: undefined;
	const draftOptions = launchConfigOptions(draft, {
		model: t({ message: "Model" }),
		effort: t({ message: "Effort" }),
		traits: {
			fast: t({ message: "Fast" }),
			thinking: t({ message: "Thinking" }),
		},
		on: t({ message: "On" }),
		off: t({ message: "Off" }),
	});
	const agents = useMemo(
		() =>
			agentChoices(
				chatConfigs.map((config) => ({
					id: config.id,
					label: config.label,
					iconId: config.iconId ?? config.presetId,
					presetId: config.presetId,
				})),
				isDark,
				{
					...(realId
						? {
								[realId]:
									configOptions.find((o) => o.category === "model")?.options ??
									[],
							}
						: {}),
					...(shown
						? {
								[shown]: browsing
									? models
									: (configOptions.find((o) => o.category === "model")
											?.options ?? []),
							}
						: {}),
				},
			),
		[chatConfigs, isDark, realId, configOptions, shown, browsing, models],
	);
	const browse = (id: string, model: string | null) => {
		setViewed(id === realId ? null : id);
		setDraftModel(model);
		setDraftEffort(null);
	};

	if (!realId)
		return onSelect && configOptions.length > 0 ? (
			<ModelPicker
				configOptions={reported}
				onOpenChange={setOpen}
				onSelect={onSelect}
				open={open}
			/>
		) : null;

	const agentSwitcher: AgentSwitcher = {
		currentPresetId: shown ?? realId,
		agents,
		onBrowse: (id) => {
			if (chatConfigs.some((config) => config.id === id)) browse(id, null);
		},
		// Only Favorites lists other agents' models, outside a browsed tab.
		onSwitch: (id, model) => {
			if (id === realId) {
				browse(realId, null);
				const current = configOptions.find(
					(option) => option.category === "model",
				);
				if (current) onSelect?.(current.id, model.id);
			} else if (browsing) browse(id, model.id);
			else
				menuDialog.afterClose(() =>
					onRequestSwitch({ configId: id, model, effort: null, direct: true }),
				);
		},
	};
	const requestSwitch = (configId: string, direct: boolean) => {
		const request: ForkSwitchRequest = {
			configId,
			model:
				draft.launchModel && draft.model
					? { id: draft.launchModel, label: draft.model.label }
					: null,
			effort: draft.launchEffort ? draft.effort : null,
			sourceModels: configOptions
				.find((option) => option.category === "model")
				?.options.map((option) => option.id),
			direct,
		};
		menuDialog.afterClose(() => onRequestSwitch(request));
	};
	const summary = [
		viewedConfig?.label,
		draft.model?.label,
		draft.effort?.label,
		context?.options.find((option) => option.id === context.currentValue)
			?.label,
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<ModelPicker
			agentSwitcher={agentSwitcher}
			configOptions={
				browsing
					? context
						? [...draftOptions, context]
						: draftOptions
					: configOptions
			}
			keepOpenOnPick={browsing}
			onCloseAutoFocus={menuDialog.onCloseAutoFocus}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) browse(realId, null);
			}}
			open={open}
			settingsExtra={
				open && ((ultracode && !browsing) || (hostUrl && shown)) ? (
					<>
						{ultracode && !browsing && (
							<ForkUltracodeToggle
								label={ultracode.label}
								on={ultracode.currentValue === "on"}
								onChange={
									onSelect &&
									((on) => onSelect(ultracode.id, on ? "on" : "off"))
								}
							/>
						)}
						{hostUrl && shown && (
							<ForkAutoCompactMenu
								key={shown}
								target={{
									hostUrl,
									agent: shown,
									accountSelection: browsing
										? catalogAccount.selection
										: accountSelection,
									model: browsing
										? draft.modelId
										: configOptions.find((o) => o.category === "model")
												?.currentValue,
									terminalId: browsing ? null : data.terminalId,
								}}
							/>
						)}
					</>
				) : undefined
			}
			pillExtra={
				ultracode?.currentValue === "on" && !browsing ? (
					<ForkUltracodeMark label={ultracode.label} />
				) : undefined
			}
			onSelect={(configId, value) => {
				if (!browsing) {
					onSelect?.(configId, value);
					return;
				}
				const model = pickedLaunchModel(draft, configId, value);
				if (model) {
					setDraftModel(model);
					setDraftEffort(null);
				}
				if (configId === LAUNCH_EFFORT_OPTION_ID) setDraftEffort(value);
				if (configId === CURSOR_CONTEXT_ID && context && draft.modelId)
					setDraftModel(cursorModelWithContext(draft.modelId, value));
			}}
			footer={
				browsing && viewedConfig ? (
					<div className="border-t">
						<ForkModelCatalogStatus
							loading={catalog.isFetching || !catalogAccount.ready}
							error={catalog.isError}
							signedOut={catalogAccount.blocked}
							refresh={() => {
								void catalog.refetch();
							}}
						/>
						<div className="flex items-center gap-2 p-1.5 pl-3">
							<span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
								{summary}
							</span>
							<DropdownMenuItem
								className="shrink-0 cursor-pointer rounded-md px-2 py-1 text-xs text-muted-foreground"
								onSelect={() => requestSwitch(viewedConfig.id, false)}
							>
								<Trans>Options</Trans>
							</DropdownMenuItem>
							<DropdownMenuItem
								className="shrink-0 cursor-pointer rounded-md bg-foreground px-2.5 py-1 text-xs font-medium text-background focus:bg-foreground/90 focus:text-background"
								onSelect={() => requestSwitch(viewedConfig.id, true)}
							>
								<Trans>Switch</Trans>
							</DropdownMenuItem>
						</div>
					</div>
				) : undefined
			}
		/>
	);
}
