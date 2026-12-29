import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { chatAccountKey } from "../../../chat-v3/forkChatKeepsAccount";
import { forkMoveWorkspaceChat } from "../../../chat-v3/forkMoveChatSession";
import {
	readRecovery,
	writeRecovery,
} from "../../../chat-v3/forkQuotaRecoveryStore";
import { protectedProcedure } from "../../index";
import { assertIsolatedAccount } from "../usage/fork-isolated-accounts";
import { agentAccountOptions } from "./account-selection";

/** Moving a chat between logins of the same agent, for the chat's account menu. */
export const forkChatAccountProcedures = {
	moveChatToAccount: protectedProcedure
		.input(
			z.object({
				agent: z.enum(["claude", "codex"]),
				sessionId: z.string().uuid(),
				targetSelection: z.string().nullable(),
				workspaceId: z.string().uuid().optional(),
				terminalId: z.string().min(1).optional(),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			if (input.targetSelection !== null)
				await assertIsolatedAccount(input.agent, input.targetSelection);
			const options = await agentAccountOptions(input.agent);
			if (!options.some((option) => option.selection === input.targetSelection))
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "account_selection_unavailable",
				});
			const remembered =
				input.workspaceId !== undefined
					? readRecovery(
							ctx.db,
							input.workspaceId,
							chatAccountKey(input.agent, input.sessionId),
						)
					: undefined;
			const result = await forkMoveWorkspaceChat(ctx.db, input.workspaceId, {
				agent: input.agent,
				sessionId: input.sessionId,
				current: [
					remembered?.hasSelection ? remembered.accountSelection : undefined,
				],
				target: input.targetSelection,
			});
			if (result.empty)
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "session_not_found",
				});
			if (input.workspaceId && input.terminalId)
				writeRecovery(ctx.db, input.workspaceId, input.terminalId, {
					hasSelection: false,
					accountSelection: null,
				});
			return { moved: result.moved };
		}),
};
