import { z } from "zod";
import {
	listParkedChats,
	parkChat,
	unparkChat,
} from "../../../chat-v3/backgroundChats";
import { protectedProcedure } from "../../index";

const WORKING = new Set(["starting", "running", "awaiting_input"]);

/** ACP chats whose pane was closed but which keep running in the background. */
export const forkBackgroundChatProcedures = {
	parkChat: protectedProcedure
		.input(
			z.object({
				workspaceId: z.string().uuid(),
				terminalId: z.string().min(1),
				title: z.string(),
				paneData: z.record(z.string(), z.unknown()),
			}),
		)
		.mutation(({ ctx, input }) => ({
			// Older desktops close what `evicted` lists without a notice.
			evicted: [] as Record<string, unknown>[],
			overLimit: parkChat(
				ctx.db,
				input,
				undefined,
				undefined,
				({ paneData }) => {
					const sessionId = (paneData as { acpSessionId?: unknown })
						.acpSessionId;
					if (typeof sessionId !== "string") return false;
					const status = ctx.runtime.chat?.().sessions.get(sessionId)?.status;
					return WORKING.has(status ?? "");
				},
			),
		})),
	parkedChats: protectedProcedure
		.input(z.object({ workspaceId: z.string().uuid() }))
		.query(({ ctx, input }) => listParkedChats(ctx.db, input.workspaceId)),
	unparkChat: protectedProcedure
		.input(z.object({ terminalId: z.string().min(1) }))
		.mutation(({ ctx, input }) => {
			unparkChat(ctx.db, input.terminalId);
		}),
};
