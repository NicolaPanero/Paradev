import { useLingui } from "@lingui/react/macro";
import { acpHarnessForPreset } from "@superset/chat/core";
import type { RendererContext } from "@superset/panes";
import { toast } from "@superset/ui/sonner";
import { workspaceTrpc } from "@superset/workspace-client";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useTerminalAgentBinding } from "renderer/hooks/host-service/useTerminalAgentBindings";
import { useWorkspaceHostUrl } from "renderer/hooks/host-service/useWorkspaceHostUrl";
import { useAgentConfigs } from "renderer/hooks/useAgentConfigs";
import type {
	ChatPaneData,
	PaneViewerData,
	TerminalPaneData,
} from "../../../../../../types";
import { markChatSessionClosed } from "../../../../../../utils/closedChatSessions";
import { prependChatPrompts } from "../../../ChatPane/utils/pendingChatPrompts";
import { useChatWiring } from "../../../ChatSession/hooks/useSessionClient";
import { forkWaitingPrompts } from "../../../ForkChatExtras/utils/forkWaitingPrompts";

export interface AgentSwitchTarget {
	presetId: string;
	label: string;
	model: { id: string; label: string } | null;
	modeId: string | undefined;
	handoffPrompt: string | null;
	/** Fork-only: the exact config and account, from the handoff dialog. */
	configId?: string;
	transferId?: string;
	accountSelection?: string | null;
	/** False once the user cancelled; the source then stays as it is. */
	isCurrent?: () => boolean;
}

/** Converts an explicit handoff in the current pane; failure leaves the source running. */
export function useForkAgentSwitch(
	workspaceId: string,
	ctx: RendererContext<PaneViewerData>,
	data: TerminalPaneData,
) {
	const { t } = useLingui();
	const binding = useTerminalAgentBinding(workspaceId, data.terminalId);
	const sourceSelection = binding?.account
		? binding.account.selection
		: data.acpAccountSelection;
	const hostUrl = useWorkspaceHostUrl(workspaceId);
	const { data: configs = [] } = useAgentConfigs(hostUrl);
	const { data: capabilities } =
		workspaceTrpc.sessionTransfer.capabilities.useQuery(undefined, {
			retry: false,
			staleTime: 60_000,
		});
	const wiring = useChatWiring();
	const queryClient = useQueryClient();
	const prepareAcpLaunch = workspaceTrpc.agents.prepareAcpLaunch.useMutation();
	const prepareFromChat =
		workspaceTrpc.sessionTransfer.prepareFromChat.useMutation();

	const switchNatively = useCallback(
		async (target: AgentSwitchTarget): Promise<boolean> => {
			const source = data.agent;
			const verified = (preset: string | undefined) =>
				Boolean(
					preset &&
						capabilities?.adapters.find((adapter) => adapter.agent === preset)
							?.verified,
				);
			const targetConfig = configs.find(
				(config) =>
					(target.configId
						? config.id === target.configId
						: config.presetId === target.presetId) &&
					acpHarnessForPreset(config.presetId),
			);
			if (
				!source?.sessionId ||
				!capabilities?.nativeAvailable ||
				!verified(source.id) ||
				!verified(target.presetId) ||
				!targetConfig?.resumeArgs?.length
			)
				return false;
			const ownsSaved =
				configs.find((config) => config.id === data.acpAgentConfigId)
					?.presetId === source.id;
			const {
				acpSessionId: _session,
				chatModelId: _model,
				chatModelLabel: _modelLabel,
				chatModeId: _mode,
				pendingPrompt: _prompt,
				pendingAttachments: _attachments,
				...rest
			} = data;
			let restoreRecovery = () => {};
			try {
				const launch = await prepareAcpLaunch.mutateAsync({
					workspaceId,
					configId: targetConfig.id,
					...(target.accountSelection !== undefined
						? { accountSelection: target.accountSelection }
						: {}),
				});
				const transfer = await prepareFromChat.mutateAsync({
					workspaceId,
					transferId: target.transferId ?? crypto.randomUUID(),
					sourceTerminalId: data.terminalId,
					sourceConfigId: ownsSaved
						? (data.acpAgentConfigId ?? source.id)
						: source.id,
					sourceSessionId: source.sessionId,
					...(sourceSelection !== undefined
						? { sourceAccountSelection: sourceSelection }
						: {}),
					targetConfigId: launch.agentConfigId,
					...(launch.accountSelection !== undefined
						? { targetAccountSelection: launch.accountSelection }
						: {}),
					targetTerminalId: data.terminalId,
				});
				const waiting = await forkWaitingPrompts(
					wiring.transport,
					data.acpSessionId,
				);
				if (target.isCurrent?.() === false) return false;
				// The source closes only once the target exists, and after the pane
				// moved to it: waiting for the close would show a stopped chat.
				if (data.acpSessionId) {
					restoreRecovery = markChatSessionClosed(data.acpSessionId);
				}
				const modelId = target.model?.id ?? launch.defaultModelId;
				const next = {
					...rest,
					agent: { id: target.presetId, sessionId: transfer.targetSessionId },
					acpAgentConfigId: launch.agentConfigId,
					acpAccountSelection: launch.accountSelection,
					...(modelId ? { chatModelId: modelId } : {}),
					...(target.model ? { chatModelLabel: target.model.label } : {}),
					...(target.modeId ? { chatModeId: target.modeId } : {}),
				};
				ctx.actions.updateData(
					waiting.length > 0
						? prependChatPrompts(next as unknown as ChatPaneData, waiting)
						: next,
				);
				ctx.actions.setTitle(target.label);
				if (data.acpSessionId)
					void wiring.transport
						.closeSession({ sessionId: data.acpSessionId })
						.catch(() => undefined);
				toast.success(t({ message: "Native handoff complete" }), {
					description: `${source.id} → ${target.label}`,
				});
				return true;
			} catch (error) {
				console.warn("[acp-chat] native agent switch failed", error);
				restoreRecovery();
				ctx.actions.updateData(data);
				if (data.acpSessionId)
					void queryClient.invalidateQueries({
						queryKey: ["acp-chat-session", data.acpSessionId],
					});
				return false;
			}
		},
		[
			ctx,
			data,
			sourceSelection,
			configs,
			capabilities,
			prepareAcpLaunch,
			prepareFromChat,
			queryClient,
			wiring.transport,
			workspaceId,
			t,
		],
	);

	return { switchInPlace: switchNatively };
}
