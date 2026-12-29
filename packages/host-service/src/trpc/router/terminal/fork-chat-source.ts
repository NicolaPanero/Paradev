import {
	canResumeTerminalChat,
	type ForkChatSource,
} from "@superset/shared/fork-terminal-chat";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { HostServiceContext } from "../../../types";

export const forkChatSourceSchema = z.object({
	agentId: z.string().min(1),
	agentSessionId: z.string().min(1),
	startedAt: z.number(),
});

export function assertForkChatSource(
	ctx: HostServiceContext,
	{ terminalId, workspaceId }: { terminalId: string; workspaceId: string },
	source: ForkChatSource,
) {
	const binding = ctx.terminalAgentStore
		.listByWorkspace(workspaceId)
		.find((row) => row.terminalId === terminalId);
	if (!canResumeTerminalChat(binding, source))
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "source_session_unavailable",
		});
}
