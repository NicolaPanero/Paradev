import { useLingui } from "@lingui/react/macro";
import type { Pane, WorkspaceStore } from "@superset/panes";
import { toast } from "@superset/ui/sonner";
import { workspaceTrpc } from "@superset/workspace-client";
import { useCallback, useMemo } from "react";
import type { StoreApi } from "zustand/vanilla";
import type {
	ChatPaneData,
	PaneViewerData,
	TerminalPaneData,
} from "../../types";
import {
	markChatSessionClosed,
	reopenChatSession,
} from "../../utils/closedChatSessions";
import { findTerminalPaneLocation } from "../../utils/focusTerminalPane";
import { useChatWiring } from "../usePaneRegistry/components/ChatSession/hooks/useSessionClient";

export interface BackgroundChat {
	terminalId: string;
	title: string;
	parkedAt: number;
	paneData: TerminalPaneData;
}

/**
 * A closed ACP chat pane keeps its agent running, as a closed terminal keeps
 * its process: the host remembers the pane so a click reopens it as a chat.
 */
export function useForkBackgroundChats(
	workspaceId: string,
	store?: StoreApi<WorkspaceStore<PaneViewerData>>,
) {
	const { t } = useLingui();
	const wiring = useChatWiring();
	const utils = workspaceTrpc.useUtils();
	const { data, isSuccess: loaded } = workspaceTrpc.agents.parkedChats.useQuery(
		{ workspaceId },
		{ refetchOnWindowFocus: false },
	);
	const { mutateAsync: parkAsync } =
		workspaceTrpc.agents.parkChat.useMutation();
	const { mutateAsync: unparkAsync } =
		workspaceTrpc.agents.unparkChat.useMutation();

	const chats = useMemo(
		() => (data ?? []) as unknown as BackgroundChat[],
		[data],
	);
	const refresh = useCallback(
		() => utils.agents.parkedChats.invalidate({ workspaceId }),
		[utils, workspaceId],
	);
	const closeChat = useCallback(
		(paneData: Partial<TerminalPaneData>) =>
			paneData.acpSessionId
				? wiring.transport
						.closeSession({ sessionId: paneData.acpSessionId })
						.catch(() => undefined)
				: Promise.resolve(),
		[wiring.transport],
	);

	const reopen = useCallback(
		(store: StoreApi<WorkspaceStore<PaneViewerData>>, chat: BackgroundChat) => {
			if (findTerminalPaneLocation(store.getState(), chat.terminalId)) return;
			if (chat.paneData.acpSessionId)
				reopenChatSession(chat.paneData.acpSessionId);
			store.getState().addTab({
				panes: [
					{
						kind: "chat-v3",
						...(chat.title ? { titleOverride: chat.title } : {}),
						data: {
							...chat.paneData,
							sessionId: chat.paneData.acpSessionId ?? null,
						} as ChatPaneData,
					},
				],
			});
			void unparkAsync({ terminalId: chat.terminalId }).then(refresh);
		},
		[unparkAsync, refresh],
	);

	const stop = useCallback(
		async (chat: BackgroundChat) => {
			if (chat.paneData.acpSessionId)
				await wiring.transport.closeSession({
					sessionId: chat.paneData.acpSessionId,
				});
			await unparkAsync({ terminalId: chat.terminalId });
			void refresh();
		},
		[wiring.transport, unparkAsync, refresh],
	);

	const makeRoom = useCallback(
		async (overLimit: BackgroundChat[]) => {
			for (const chat of overLimit) {
				try {
					await stop(chat);
				} catch (error) {
					console.warn("[acp-chat] could not stop a background chat", error);
					continue;
				}
				const title = chat.paneData.chatTitle || chat.title;
				toast(
					title
						? t({ message: `Stopped the background chat “${title}”` })
						: t({ message: "Stopped a background chat" }),
					{
						description: t({
							message:
								"This workspace reached its limit of background chats, so the oldest idle one was stopped. Its history is kept.",
						}),
						...(store
							? {
									action: {
										label: t({ message: "Reopen" }),
										onClick: () => reopen(store, chat),
									},
								}
							: {}),
					},
				);
			}
		},
		[stop, reopen, store, t],
	);

	const park = useCallback(
		async (pane: Pane<PaneViewerData>) => {
			const {
				pendingPrompt: _prompt,
				pendingAttachments: _attachments,
				...paneData
			} = pane.data as TerminalPaneData;
			if (pane.kind === "chat-v3") {
				paneData.acpSessionId = (pane.data as ChatPaneData).sessionId;
				paneData.agentSurface = "acp";
			}
			if (paneData.acpSessionId) markChatSessionClosed(paneData.acpSessionId);
			if (!paneData.acpSessionId && !paneData.agent?.sessionId) return;
			try {
				const { evicted, overLimit } = await parkAsync({
					workspaceId,
					terminalId: paneData.terminalId,
					title:
						pane.titleOverride ??
						paneData.chatTitle ??
						paneData.agent?.id ??
						"",
					paneData,
				});
				await Promise.all(evicted.map(closeChat));
				await makeRoom((overLimit ?? []) as unknown as BackgroundChat[]);
				void refresh();
			} catch (error) {
				console.warn("[acp-chat] could not keep the chat in background", error);
				await closeChat(paneData);
			}
		},
		[parkAsync, workspaceId, closeChat, makeRoom, refresh],
	);

	/** Reopens a background chat that has no pane; false when there is none. */
	const reopenParked = useCallback(
		(store: StoreApi<WorkspaceStore<PaneViewerData>>, terminalId: string) => {
			const chat = chats.find((parked) => parked.terminalId === terminalId);
			if (!chat || findTerminalPaneLocation(store.getState(), terminalId))
				return false;
			reopen(store, chat);
			return true;
		},
		[chats, reopen],
	);

	return { chats, loaded, park, reopen, reopenParked, stop };
}
