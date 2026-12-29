import { acpHarnessForPreset, ultracodeOption } from "@superset/chat/core";
import { useState } from "react";
import type { AgentSelectAgent } from "renderer/components/AgentSelect";
import { useForkCreationAccount } from "renderer/components/ForkAccountPicker";
import { useAcpChatEnabled } from "renderer/hooks/useAcpChatEnabled";
import { useForkModelCatalog } from "renderer/hooks/useForkModelCatalog";
import {
	agentLaunchPreset,
	type ForkLaunchSelection,
	forkCatalogSelection,
	requestedCatalogModel,
} from "renderer/lib/fork-model-options";
import { useLaunchSelection } from "../useLaunchSelection";

function usesForkCatalog(presetId: string | null) {
	return (
		presetId === "claude" || presetId === "codex" || presetId === "cursor-agent"
	);
}

export function useForkCreationSelections(input: {
	hostUrl: string | null;
	agent: string;
	agents: AgentSelectAgent[];
	presetId: string | null;
	projectId: string | null;
	resetKey: number;
	enabled: boolean;
}) {
	const forkModel = !!input.hostUrl && usesForkCatalog(input.presetId);
	const { choices, selection, saved, setModel, setEffort } = useLaunchSelection(
		{
			agents: input.hostUrl
				? input.agents.filter(
						(agent) => !usesForkCatalog(agentLaunchPreset(agent)),
					)
				: input.agents,
			selectedAgent: input.agent,
			selectedPresetId: input.presetId,
			hostUrl: input.enabled ? input.hostUrl : null,
			projectId: input.hostUrl ? (input.projectId ?? undefined) : undefined,
		},
	);
	const requestedModel = requestedCatalogModel(input.presetId, saved.model);
	const forkAccount = useForkCreationAccount(
		input.hostUrl,
		input.agent,
		input.presetId,
		requestedModel,
		input.resetKey,
	);
	const forkCatalog = useForkModelCatalog({
		hostUrl: input.hostUrl,
		agent: input.agent,
		accountSelection: forkAccount.selection,
		projectId: input.projectId ?? undefined,
		model: requestedModel,
		enabled:
			forkModel &&
			input.enabled &&
			((input.presetId !== "claude" && input.presetId !== "codex") ||
				forkAccount.available),
	});
	const opensAsChat =
		useAcpChatEnabled() && Boolean(acpHarnessForPreset(input.presetId));
	const choiceKey = `${input.resetKey}:${input.agent}`;
	const [ultracodeFor, setUltracodeFor] = useState<string | null>(null);
	const ultracodeOn = ultracodeFor === choiceKey;
	const runtime = choices.find((choice) => choice.presetId === input.agent);
	const launch: ForkLaunchSelection = forkModel
		? forkCatalogSelection({
				presetId: input.presetId,
				catalog: forkCatalog,
				...saved,
			})
		: { ...selection, modelId: selection.model?.id ?? null };
	return {
		runtimeChoices: choices,
		selection: launch,
		setModel,
		setEffort,
		launchModel: launch.launchModel,
		launchEffort: launch.launchEffort,
		forkAccount: {
			...forkAccount,
			ultracode:
				ultracodeOn &&
				opensAsChat &&
				Boolean(ultracodeOption(forkCatalog.configOptions)),
		},
		ultracode: opensAsChat
			? {
					on: ultracodeOn,
					onChange: (on: boolean) => setUltracodeFor(on ? choiceKey : null),
				}
			: undefined,
		catalog: {
			configOptions: forkCatalog.configOptions,
			supportsCursorContext: forkCatalog.supportsCursorContext,
			isFetching: forkModel ? forkCatalog.isFetching : !!runtime?.loading,
			isError: forkModel && forkCatalog.isError,
			refetch: forkModel ? forkCatalog.refetch : runtime?.onLoad,
		},
	};
}
