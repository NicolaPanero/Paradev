import { randomUUID } from "node:crypto";
import { z } from "zod";
import { resolveHostAgentConfig } from "../../../terminal-agents/agent-config";
import type { HostServiceContext } from "../../../types";
import { protectedProcedure } from "../../index";
import {
	agentsRouter,
	chatLaunchTarget,
	reactivateWorkspace,
} from "../agents/agents";
import { createChatSession } from "../sessions/create-chat-session";
import {
	requireChatRuntime,
	requireSessionWorkspace,
} from "../sessions/session-service";
import { seedWorkspaceAgentTrust } from "../workspace-creation/shared/seed-agent-trust";
import {
	type ForkMovedChat,
	forkFail,
	forkMoveChat,
	forkMoveChatInput,
	forkShowChat,
} from "./fork-move-chat";
import { sessionTransferRouter } from "./session-transfer";

const openInput = z.object({
	/** Where a chat opens when its own folder is not a workspace. */
	workspaceId: z.string().uuid(),
	chatId: z.string().min(1).max(128),
	prompt: z.string().max(100_000).default(""),
});

export interface ForkOpenedChat {
	/** `running`: it was open already, and nothing was started. */
	state: "running" | "resumed";
	workspaceId: string;
	terminalId: string;
	/** Null for an agent that runs in a terminal. */
	sessionId: string | null;
	agent: string;
	shownInApp: boolean;
}

/** Opens a chat that is on this computer, as the import dialog of the app does. */
async function openChat(
	ctx: HostServiceContext,
	input: z.output<typeof openInput>,
): Promise<ForkOpenedChat> {
	const transfer = sessionTransferRouter.createCaller(ctx);
	const chats = await transfer.externalSessions({
		workspaceId: input.workspaceId,
		preview: false,
	});
	const chat = chats.find(({ sessionId }) => sessionId === input.chatId);
	if (!chat)
		return forkFail(
			"NOT_FOUND",
			"This project has no chat with this ID on this computer",
		);
	const config = resolveHostAgentConfig(ctx.db, chat.agent);
	if (!config)
		return forkFail("NOT_FOUND", `There is no agent "${chat.agent}"`);
	const workspaceId = chat.workspaceId ?? input.workspaceId;
	if (chat.terminalId) {
		const sessionId =
			ctx.terminalAgentStore.getChat(chat.terminalId)?.chatSessionId ?? null;
		return {
			state: "running",
			workspaceId,
			terminalId: chat.terminalId,
			sessionId,
			agent: config.label,
			shownInApp:
				!!sessionId && (await forkShowChat(ctx, workspaceId, sessionId)),
		};
	}

	const workspace = requireSessionWorkspace(ctx, workspaceId);
	const launch = {
		workspaceId,
		agent: config.id,
		prompt: input.prompt,
		surface: "chat" as const,
	};
	const target = chatLaunchTarget(ctx.db, launch);
	const runtime = requireChatRuntime(ctx);
	if (!target || !runtime.live.supports(target.harness))
		return forkFail(
			"PRECONDITION_FAILED",
			`${config.label} cannot chat on this computer`,
		);

	if (chat.agent === "cursor-agent")
		await agentsRouter.createCaller(ctx).prepareCursorSurface({
			workspaceId,
			configId: config.id,
			sessionId: chat.sessionId,
			from: "cli",
		});
	if (chat.agent === "claude" && !chat.workspaceId && chat.cwd)
		await transfer.bringClaudeChat({
			workspaceId,
			sessionId: chat.sessionId,
			accountSelection: chat.accountSelection,
			sourceCwd: chat.cwd,
		});
	await seedWorkspaceAgentTrust(ctx.db, workspace, config);
	const isManaged = chat.agent === "claude" || chat.agent === "codex";
	const { terminalId, sessionId } = createChatSession(
		runtime,
		target,
		{ ...launch, resumeSessionId: chat.sessionId },
		workspace.worktreePath,
		randomUUID(),
		undefined,
		{
			agentConfigId: config.id,
			accountSelection: isManaged ? chat.accountSelection : undefined,
		},
	);
	reactivateWorkspace(ctx, workspace);
	return {
		state: "resumed",
		workspaceId,
		terminalId,
		sessionId,
		agent: config.label,
		shownInApp: await forkShowChat(ctx, workspaceId, sessionId),
	};
}

export const forkAgentChatProcedures = {
	agentOpenChat: protectedProcedure
		.input(openInput)
		.mutation(
			({ ctx, input }): Promise<ForkOpenedChat> => openChat(ctx, input),
		),
	agentMoveChat: protectedProcedure
		.input(forkMoveChatInput)
		.mutation(
			({ ctx, input }): Promise<ForkMovedChat> => forkMoveChat(ctx, input),
		),
};
