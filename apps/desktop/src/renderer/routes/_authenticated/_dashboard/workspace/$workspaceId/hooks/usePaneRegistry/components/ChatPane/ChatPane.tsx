import type { RendererContext } from "@superset/panes";
import { AGENT_IDENTITY_LABELS } from "@superset/shared/agent-catalog";
import { useCallback, useMemo, useRef } from "react";
import { useWorkspaceHostUrl } from "renderer/hooks/host-service/useWorkspaceHostUrl";
import { useAgentConfigs } from "renderer/hooks/useAgentConfigs";
import { LinkHoverHint } from "renderer/lib/clickPolicy";
import type { OpenReviewDiff } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/hooks/useReviewCommentNavigation";
import { useRightPaneLinkTarget } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/providers/RightPaneLinkTargetProvider";
import type {
	ChatPaneData,
	OpenFile,
	PaneViewerData,
} from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/types";
import { openFilePathsIn } from "renderer/routes/_authenticated/_dashboard/workspace/$workspaceId/utils/openFilePathsIn";
import {
	attachCloudLaunch,
	isCloudLaunchHeld,
	releaseCloudLaunch,
} from "renderer/stores/workspace-creates/pendingCloudLaunch";
import { useLinkClickHint } from "../../hooks/useLinkClickHint";
import { chatDraftKey } from "../../utils/chatDraftKey";
import { openChatHistory } from "../../utils/chatHistoryOpen";
import { forkedChatPaneData } from "../../utils/forkedChatPaneData";
import { hasComposerDraft } from "../ChatSession/components/Composer/hooks/useComposerDraft";
import type { OpenDiff } from "../ChatSession/providers/ChatPaneActionsProvider";
import { AcpChatPane } from "./components/AcpChatPane";
import { AgentChatPane } from "./components/AgentChatPane";
import { useOpenChatLink } from "./hooks/useOpenChatLink";
import { useOpenChatPage } from "./hooks/useOpenChatPage";
import { clearForkLegacyAgentTitle } from "./utils/fork-legacy-agent-title";
import {
	pendingChatPrompts,
	prependChatPrompts,
} from "./utils/pendingChatPrompts";
import { restartedChatPaneData } from "./utils/restartedChatPaneData";
import { syncChatSessionInfo } from "./utils/syncChatSessionInfo";

export function ChatPane({
	ctx,
	onOpenDiff,
	onOpenFile,
	onRevealPath,
	workspaceId,
}: {
	ctx: RendererContext<PaneViewerData>;
	workspaceId: string;
	onOpenDiff: OpenReviewDiff;
	onOpenFile: OpenFile;
	onRevealPath: (path: string, options?: { isDirectory?: boolean }) => void;
}) {
	const data = ctx.pane.data as ChatPaneData;
	const hostUrl = useWorkspaceHostUrl(workspaceId);
	const { data: configs } = useAgentConfigs(hostUrl);
	const agentLabel =
		data.agentLabel ??
		configs?.find((config) => config.id === data.acpAgentConfigId)?.label ??
		AGENT_IDENTITY_LABELS[data.agent?.id as keyof typeof AGENT_IDENTITY_LABELS];
	const openPage = useOpenChatPage(ctx.store);
	const { hint, showHint } = useLinkClickHint();
	const openLink = useOpenChatLink({
		store: ctx.store,
		workspaceId,
		onOpenFile,
		onRevealPath,
		showHint,
	});
	const rightPane = useRightPaneLinkTarget();
	const fileViewerStore = rightPane?.store ?? ctx.store;
	const getOpenFilePaths = useCallback(
		() => new Set(openFilePathsIn(fileViewerStore.getState())),
		[fileViewerStore],
	);
	const latest = useRef(data);
	latest.current = data;
	const paneId = ctx.pane.id;
	const onOpenHistory = useCallback(() => openChatHistory(paneId), [paneId]);
	const openDiff = useCallback<OpenDiff>(
		(filter, path) =>
			onOpenDiff(path ?? "", false, undefined, undefined, undefined, filter),
		[onOpenDiff],
	);
	const agentId = data.agent?.id;
	const store = ctx.store;
	const onNewChat = useCallback(
		(label: string | undefined) => {
			if (!agentId) return;
			store.getState().addTab({
				panes: [
					{
						kind: "chat-v3",
						data: {
							terminalId: crypto.randomUUID(),
							sessionId: null,
							agent: { id: agentId },
							...(label ? { chatTitle: label } : {}),
						} satisfies ChatPaneData,
					},
				],
			});
		},
		[agentId, store],
	);
	const { pendingPrompt, pendingAttachments, queuedPrompts } = data;
	const pendingPrompts = useMemo(
		() =>
			pendingChatPrompts({ pendingPrompt, pendingAttachments, queuedPrompts }),
		[pendingPrompt, pendingAttachments, queuedPrompts],
	);

	const clearPendingPrompts = () => {
		const {
			pendingPrompt: _sent,
			pendingAttachments: _attached,
			queuedPrompts: _queued,
			...rest
		} = latest.current;
		latest.current = rest;
		ctx.actions.updateData(rest);
	};

	const clearLaunchPrompt = useCallback(() => {
		const {
			launchPrompt: _delivered,
			launchSessionId: _launched,
			...rest
		} = latest.current;
		latest.current = rest;
		ctx.actions.updateData(rest);
	}, [ctx.actions]);

	if (data.agentSession) {
		return (
			<>
				<AgentChatPane
					agentSessionId={data.agentSession.id}
					agentName={data.agentSession.agentName}
					workspaceId={workspaceId}
					isActive={ctx.isActive}
					pendingPrompts={pendingPrompts}
					onPendingPromptsSent={clearPendingPrompts}
					onOpenFile={onOpenFile}
					onOpenPage={openPage}
					onOpenLink={openLink}
					getOpenFilePaths={getOpenFilePaths}
					onOpenHistory={onOpenHistory}
				/>
				<LinkHoverHint
					hoverLabel={null}
					hoverPosition={null}
					clickHint={hint}
				/>
			</>
		);
	}

	return (
		<>
			<AcpChatPane
				key={`${data.draftId ?? data.terminalId}:${data.agent?.id}`}
				agent={data.agent}
				awaitingMove={data.awaitingMove}
				onMoveArrived={() => {
					const { awaitingMove: _arrived, ...rest } = latest.current;
					latest.current = rest;
					ctx.actions.updateData(rest);
				}}
				draftId={data.draftId}
				isActive={ctx.isActive}
				onPendingPromptsSent={clearPendingPrompts}
				onLaunchPromptDelivered={clearLaunchPrompt}
				onLaunchMoved={(sessionId) => {
					latest.current = {
						...latest.current,
						sessionId,
						launchSessionId: sessionId,
					};
					ctx.actions.updateData(latest.current);
				}}
				onLaunchedInTerminal={() => {
					if (
						pendingPrompts.length > 0 ||
						hasComposerDraft(chatDraftKey(data.draftId ?? data.terminalId))
					) {
						latest.current = releaseCloudLaunch(latest.current);
						ctx.actions.updateData(latest.current);
						return;
					}
					store
						.getState()
						.replaceState((state) =>
							attachCloudLaunch(state, paneId, data.terminalId),
						);
				}}
				onQueuePrompt={(content) => {
					latest.current = {
						...latest.current,
						queuedPrompts: [...(latest.current.queuedPrompts ?? []), content],
					};
					ctx.actions.updateData(latest.current);
				}}
				onRestoreQueuedPrompts={(prompts) => {
					latest.current = prependChatPrompts(latest.current, prompts);
					ctx.actions.updateData(latest.current);
				}}
				pendingPrompts={pendingPrompts}
				agentConfigId={data.acpAgentConfigId}
				accountSelection={data.acpAccountSelection}
				launching={isCloudLaunchHeld(data)}
				launchPrompt={data.launchPrompt}
				modelId={data.chatModelId}
				effortId={data.chatEffortId}
				modeId={data.chatModeId}
				onSessionInfo={(info) => {
					const next = syncChatSessionInfo(ctx, info, agentLabel);
					if (next) latest.current = next;
				}}
				onSwitchAgent={({ presetId, label, model, modeId, handoffPrompt }) => {
					clearForkLegacyAgentTitle(ctx, agentLabel);
					ctx.actions.updateData(
						restartedChatPaneData(data, {
							agentLabel: label,
							agent: { id: presetId },
							chatTitle: label,
							...(model ? { chatModelId: model.id } : {}),
							...(modeId ? { chatModeId: modeId } : {}),
							...(handoffPrompt ? { pendingPrompt: handoffPrompt } : {}),
						}),
					);
				}}
				onOpenAgentChat={({
					presetId,
					label,
					model,
					modeId,
					handoffPrompt,
					agentConfigId,
					accountSelection,
				}) =>
					ctx.store.getState().addTab({
						panes: [
							{
								kind: "chat-v3",
								data: {
									agentLabel: label,
									terminalId: crypto.randomUUID(),
									sessionId: null,
									agent: { id: presetId },
									chatTitle: label,
									...(model ? { chatModelId: model.id } : {}),
									...(modeId ? { chatModeId: modeId } : {}),
									...(agentConfigId ? { acpAgentConfigId: agentConfigId } : {}),
									...(accountSelection !== undefined
										? { acpAccountSelection: accountSelection }
										: {}),
									...(handoffPrompt ? { pendingPrompt: handoffPrompt } : {}),
								} satisfies ChatPaneData,
							},
						],
					})
				}
				onOpenForkedChat={(fork) => {
					ctx.store.getState().addTab({
						panes: [
							{
								kind: "chat-v3",
								...(ctx.pane.titleOverride
									? { titleOverride: ctx.pane.titleOverride }
									: {}),
								data: forkedChatPaneData(latest.current, fork),
							},
						],
					});
				}}
				onRewound={(prompt) => {
					const { agent, chatModelId, chatEffortId, chatModeId } =
						latest.current;
					ctx.actions.updateData(
						restartedChatPaneData(latest.current, {
							...(agent ? { agent: { id: agent.id } } : {}),
							...(chatModelId ? { chatModelId } : {}),
							...(chatEffortId ? { chatEffortId } : {}),
							...(chatModeId ? { chatModeId } : {}),
							pendingPrompt: prompt,
						}),
					);
				}}
				onModeChange={(chatModeId) => {
					latest.current = { ...latest.current, chatModeId };
					ctx.actions.updateData(latest.current);
				}}
				onSessionCreated={(sessionId, pendingPrompt, accountSelection) => {
					const {
						launchPrompt: _launch,
						launchSessionId: _launched,
						...rest
					} = latest.current;
					const resumed = {
						...rest,
						sessionId,
						...(accountSelection
							? { acpAccountSelection: accountSelection }
							: {}),
					};
					latest.current = pendingPrompt
						? prependChatPrompts(resumed, [pendingPrompt])
						: resumed;
					ctx.actions.updateData(latest.current);
				}}
				onOpenDiff={openDiff}
				onOpenFile={onOpenFile}
				onOpenPage={openPage}
				onOpenLink={openLink}
				getOpenFilePaths={getOpenFilePaths}
				onOpenHistory={onOpenHistory}
				onNewChat={agentId ? onNewChat : undefined}
				sessionId={data.sessionId}
				terminalId={data.terminalId}
				workspaceId={workspaceId}
			/>
			<LinkHoverHint hoverLabel={null} hoverPosition={null} clickHint={hint} />
		</>
	);
}
