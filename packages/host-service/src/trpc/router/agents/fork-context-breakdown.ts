import { z } from "zod";
import { withAnnouncedWindow } from "../../../fork-auto-compact/fork-claude-threshold";
import type { HostServiceContext } from "../../../types";
import { protectedProcedure } from "../../index";

/** On demand, never during a turn: the chat does not wait for this. */
export async function readContextBreakdown(
	ctx: Pick<HostServiceContext, "terminalAgentStore" | "runtime">,
	terminalId: string,
): Promise<ForkContextBreakdown | null> {
	const chatSessionId =
		ctx.terminalAgentStore.getChat(terminalId)?.chatSessionId;
	const live = chatSessionId
		? ctx.runtime.chat?.()?.live.get(chatSessionId)
		: null;
	const usage = live ? await live.contextBreakdown() : null;
	return usage ? withAnnouncedWindow(usage as ForkContextBreakdown) : null;
}

export const forkContextBreakdownProcedures = {
	contextBreakdown: protectedProcedure
		.input(z.object({ terminalId: z.string().min(1).max(128) }))
		.query(async ({ ctx, input }) => ({
			usage: await readContextBreakdown(ctx, input.terminalId),
		})),
};

export interface ForkContextBreakdown {
	categories: {
		name: string;
		tokens: number;
		color?: string;
		kind?: "used" | "free" | "buffer" | "deferred";
		isDeferred?: boolean;
	}[];
	totalTokens: number;
	maxTokens: number;
	rawMaxTokens?: number;
	percentage: number;
	autoCompactThreshold?: number;
	autocompactSource?: string;
	autoWindowAhead?: number;
	isAutoCompactEnabled?: boolean;
	memoryFiles?: { path: string; type: string; tokens: number }[];
	mcpTools?: {
		name: string;
		serverName: string;
		tokens: number;
		isLoaded?: boolean;
	}[];
}
