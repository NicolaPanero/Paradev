import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { presetForAcpHarness } from "@superset/chat/core";
import type { ChatRuntime } from "@superset/chat-runtime";
import { forkModelResetChange } from "@superset/shared/fork-chat-model";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { forkCheckAgent } from "../../../fork-integrations/fork-check-agents";
import { isVerifiedNativeAgent } from "../../../session-transfer/registry";
import { TxcriptTransferProvider } from "../../../session-transfer/txcript";
import { resolveHostAgentConfig } from "../../../terminal-agents/agent-config";
import { sendToAgent } from "../../../terminal-agents/send-to-agent";
import type { HostServiceContext } from "../../../types";
import {
	agentsRouter,
	chatLaunchTarget,
	reactivateWorkspace,
} from "../agents/agents";
import { terminalLaunchConfigId } from "../agents/fork-launch";
import { panesRouter } from "../panes/panes";
import { createChatSession } from "../sessions/create-chat-session";
import {
	requireChatRuntime,
	requireSessionWorkspace,
} from "../sessions/session-service";
import { seedWorkspaceAgentTrust } from "../workspace-creation/shared/seed-agent-trust";
import { sessionTransferRouter } from "./session-transfer";

export const forkMoveChatInput = z.object({
	/** Where the chat is looked for, and where it opens when its folder is not a workspace. */
	workspaceId: z.string().uuid(),
	/** Left out for the chat that runs in `terminalId`. */
	chatId: z.string().min(1).max(128).optional(),
	terminalId: z.string().min(1).max(128).optional(),
	/** The agent that goes on with the chat. */
	agent: z.string().min(1).max(200),
	accountSelection: z.string().min(1).max(4096).optional(),
	model: z.string().min(1).max(200).optional(),
	effort: z.string().min(1).max(100).optional(),
	prompt: z.string().max(100_000).default(""),
	/** Starts a new chat with the messages as text, for a chat that cannot be copied. */
	asText: z.boolean().default(false),
});
type MoveInput = z.output<typeof forkMoveChatInput>;

interface MovedChat {
	state: "moved";
	agent: string;
	workspaceId: string;
	terminalId: string;
	sessionId: string;
	shownInApp: boolean;
	/** Older messages that a copy as text does not have. */
	messagesLeftOut: number;
}
export type ForkMovedChat =
	| MovedChat
	/** The chat still answers. It moves when the answer ends. */
	| { state: "scheduled"; agent: string }
	| { state: "refused"; agent: string; reason: string };

interface ChatSource {
	agent: string;
	/** The ID that the agent gave to the conversation. */
	sessionId: string;
	configId: string;
	accountSelection?: string | null;
	workspaceId: string;
	/** Null for a chat that is closed. */
	terminalId: string | null;
	/** The ID in the app. Left out for a chat that was never opened there. */
	chatSessionId?: string;
}

/** Tests make the waits short. */
export const forkMoveTiming = {
	pollMs: 500,
	settleMs: 500,
	modelMs: 60_000,
	/** An agent that is ready for this long and lists no models has none. */
	readyMs: 3_000,
};

const REASONS: Record<string, string> = {
	native_pair_unavailable: "these two agents do not share chats",
	native_unavailable: "the app has no converter on this computer",
	source_unavailable: "the file of the chat was not found",
	source_empty: "the chat has no messages yet",
	source_too_large: "the chat is too long",
	conversion_timeout: "the copy took too long",
	context_unavailable: "the chat has no messages that can be read",
};
const reasonOf = (error: unknown) => {
	const message = error instanceof Error ? error.message : String(error);
	return REASONS[message] ?? message;
};

export function forkFail(
	code: "NOT_FOUND" | "BAD_REQUEST" | "PRECONDITION_FAILED",
	message: string,
): never {
	throw new TRPCError({ code, message });
}

export const forkShowChat = (
	ctx: HostServiceContext,
	workspaceId: string,
	sessionId: string,
	focus = false,
): Promise<boolean> =>
	panesRouter
		.createCaller(ctx)
		.newTab({ workspaceId, sessionId, focus })
		.then(
			() => true,
			() => false,
		);

/** The settings a chat started with, or those of its agent when they are gone. */
const startConfig = (
	ctx: HostServiceContext,
	agent: string,
	configId: string | null | undefined,
) =>
	configId && resolveHostAgentConfig(ctx.db, configId)?.presetId === agent
		? configId
		: agent;

function openSource(
	ctx: HostServiceContext,
	terminalId: string,
): ChatSource | null {
	const binding = ctx.terminalAgentStore.getChatOrTerminalAgent(terminalId);
	if (!binding?.agentSessionId || binding.endedAt) return null;
	const { agentId: agent, chatSessionId, workspaceId, account } = binding;
	const launch = chatSessionId
		? ctx.runtime.chat?.()?.live.get(chatSessionId)?.launchOptions
		: { agentConfigId: terminalLaunchConfigId(workspaceId, terminalId, agent) };
	if (!launch) return null;
	return {
		agent,
		sessionId: binding.agentSessionId,
		configId: startConfig(ctx, agent, launch.agentConfigId),
		accountSelection: account
			? account.selection
			: "accountSelection" in launch
				? launch.accountSelection
				: undefined,
		workspaceId,
		terminalId,
		chatSessionId,
	};
}

async function closedSource(
	ctx: HostServiceContext,
	workspaceId: string,
	chatId: string,
): Promise<ChatSource | null> {
	const stored = ctx.runtime
		.chat?.()
		?.commands.getSession({ sessionId: chatId }).session;
	const sessionId = stored?.harnessSessionId ?? chatId;
	const chats = await sessionTransferRouter
		.createCaller(ctx)
		.externalSessions({ workspaceId, preview: false });
	const chat = chats.find((candidate) => candidate.sessionId === sessionId);
	const agent = stored ? presetForAcpHarness(stored.harness) : chat?.agent;
	if (!agent) return null;
	return {
		agent,
		sessionId,
		configId: startConfig(ctx, agent, stored?.agentConfigId),
		accountSelection:
			agent === "claude" || agent === "codex"
				? chat?.accountSelection
				: undefined,
		workspaceId: stored?.scopeId ?? chat?.workspaceId ?? workspaceId,
		terminalId: null,
		chatSessionId: stored?.sessionId,
	};
}

async function findSource(
	ctx: HostServiceContext,
	{ workspaceId, chatId, terminalId }: MoveInput,
): Promise<ChatSource> {
	if (!chatId)
		return (
			(terminalId ? openSource(ctx, terminalId) : null) ??
			forkFail("NOT_FOUND", "No agent chat runs here. Name the chat to move")
		);
	const running = ctx.terminalAgentStore
		.list()
		.find(
			(binding) =>
				!binding.endedAt &&
				[binding.chatSessionId, binding.agentSessionId].includes(chatId),
		);
	return (
		(running ? openSource(ctx, running.terminalId) : null) ??
		(await closedSource(ctx, workspaceId, chatId)) ??
		forkFail(
			"NOT_FOUND",
			"This project has no chat with this ID on this computer",
		)
	);
}

function isAnswering(ctx: HostServiceContext, source: ChatSource): boolean {
	if (!source.terminalId) return false;
	if (source.chatSessionId) {
		const live = ctx.runtime.chat?.()?.live.get(source.chatSessionId);
		if (!live) return false;
		const { status, queuePaused } = live.state;
		return (
			["starting", "running", "awaiting_input"].includes(status) ||
			(live.queuedCount > 0 && !queuePaused)
		);
	}
	const binding = ctx.terminalAgentStore.get(source.terminalId);
	return (
		!!binding &&
		!binding.endedAt &&
		!["Attached", "Stop", "Failed"].includes(binding.lastEventType)
	);
}

/** A copied chat names the model of its first agent, which the new one cannot run. */
async function useOwnModel(
	runtime: ChatRuntime,
	sessionId: string,
	presetId: string,
): Promise<void> {
	let until = Date.now() + forkMoveTiming.modelMs;
	let isReady = false;
	while (Date.now() < until) {
		const state = runtime.live.get(sessionId)?.state;
		if (!state || state.status === "dead") return;
		const model = state.configOptions?.find(
			({ category, options }) => category === "model" && options.length > 0,
		);
		if (model) {
			const change = forkModelResetChange(
				[model],
				presetId,
				model.options.map(({ id }) => id),
			);
			if (change)
				await runtime.commands.setConfigOption({
					commandId: randomUUID(),
					sessionId,
					...change,
				});
			return;
		}
		if (state.status === "idle" && !isReady) {
			isReady = true;
			until = Math.min(until, Date.now() + forkMoveTiming.readyMs);
		}
		await wait(forkMoveTiming.pollMs);
	}
}

type PreparedLaunch = Awaited<
	ReturnType<ReturnType<typeof agentsRouter.createCaller>["prepareAcpLaunch"]>
>;

async function moveNow(
	ctx: HostServiceContext,
	source: ChatSource,
	prepared: PreparedLaunch,
	input: MoveInput,
	focus: boolean,
): Promise<MovedChat> {
	const { workspaceId } = source;
	const { agentConfigId, accountSelection } = prepared;
	const workspace = requireSessionWorkspace(ctx, workspaceId);
	const runtime = requireChatRuntime(ctx);
	const launch = {
		workspaceId,
		agent: agentConfigId,
		prompt: "",
		surface: "chat" as const,
	};
	const config = resolveHostAgentConfig(ctx.db, agentConfigId);
	const target = chatLaunchTarget(ctx.db, launch);
	if (!config || !target) throw new Error("session_unavailable");
	const transfer = sessionTransferRouter.createCaller(ctx);
	const terminalId = randomUUID();
	const model = input.model ?? prepared.defaultModelId ?? undefined;
	const from = {
		workspaceId,
		sourceTerminalId: source.terminalId ?? randomUUID(),
		sourceConfigId: source.configId,
		sourceSessionId: source.sessionId,
		sourceAccountSelection: source.accountSelection,
		sourceExternal: !source.chatSessionId,
		targetConfigId: agentConfigId,
	};
	const text = input.asText
		? await transfer.prepareContextFromChat({ ...from, targetModelId: model })
		: null;
	const copy = text
		? null
		: await transfer.prepareFromChat({
				...from,
				transferId: randomUUID(),
				targetAccountSelection: accountSelection,
				targetTerminalId: terminalId,
			});
	await seedWorkspaceAgentTrust(ctx.db, workspace, config);
	const { sessionId } = createChatSession(
		runtime,
		target,
		{
			...launch,
			model,
			effort: input.effort,
			resumeSessionId: copy?.targetSessionId,
		},
		workspace.worktreePath,
		terminalId,
		undefined,
		{ agentConfigId, accountSelection },
	);
	reactivateWorkspace(ctx, workspace);
	const firstMessage = [text?.prompt, input.prompt]
		.filter(Boolean)
		.join("\n\n");
	const start = async () => {
		if (copy && !model)
			await useOwnModel(runtime, sessionId, config.presetId).catch((error) =>
				console.warn("[fork-chats] could not set the model", error),
			);
		if (firstMessage)
			runtime.commands.prompt({
				commandId: randomUUID(),
				sessionId,
				clientId: randomUUID(),
				content: [{ type: "text", text: firstMessage }],
			});
	};
	void start().catch((error) =>
		console.warn("[fork-chats] could not send the first message", error),
	);
	return {
		state: "moved",
		agent: config.label,
		workspaceId,
		terminalId,
		sessionId,
		shownInApp: await forkShowChat(ctx, workspaceId, sessionId, focus),
		messagesLeftOut: text?.omitted ?? 0,
	};
}

const waiting = new Map<string, AbortController>();

/** The last request for a chat replaces the one that waits. */
async function afterAnswer(
	ctx: HostServiceContext,
	source: ChatSource & { terminalId: string },
	move: () => Promise<unknown>,
): Promise<void> {
	const { terminalId } = source;
	waiting.get(terminalId)?.abort();
	const controller = new AbortController();
	waiting.set(terminalId, controller);
	do {
		while (isAnswering(ctx, source)) await wait(forkMoveTiming.pollMs);
		await wait(forkMoveTiming.settleMs);
	} while (isAnswering(ctx, source));
	if (controller.signal.aborted) return;
	waiting.delete(terminalId);
	await move();
}

/** Lets another agent go on with a chat: a native copy, or its messages as text. */
export async function forkMoveChat(
	ctx: HostServiceContext,
	input: MoveInput,
): Promise<ForkMovedChat> {
	const source = await findSource(ctx, input);
	const config = resolveHostAgentConfig(ctx.db, input.agent);
	if (!config)
		return forkFail("NOT_FOUND", `There is no agent "${input.agent}"`);
	const { id, label: agent, presetId } = config;
	if (presetId === source.agent)
		return forkFail(
			"BAD_REQUEST",
			`This chat is already with ${agent}. Its account changes in the app`,
		);
	const { workspaceId, terminalId } = source;
	const target = chatLaunchTarget(ctx.db, {
		workspaceId,
		agent: id,
		prompt: "",
		surface: "chat",
	});
	if (!target || !requireChatRuntime(ctx).live.supports(target.harness))
		return forkFail(
			"PRECONDITION_FAILED",
			`${agent} cannot chat on this computer`,
		);
	const { accountSelection, model, effort } = input;
	await forkCheckAgent(ctx, id, {
		surface: "chat",
		accountSelection,
		model,
		effort,
	});
	const prepared = await agentsRouter
		.createCaller(ctx)
		.prepareAcpLaunch({ workspaceId, configId: id, accountSelection });
	const refused = (error: unknown): ForkMovedChat => ({
		state: "refused",
		agent,
		reason: reasonOf(error),
	});
	if (!input.asText) {
		if (
			!isVerifiedNativeAgent(source.agent) ||
			!isVerifiedNativeAgent(presetId)
		)
			return refused("native_pair_unavailable");
		const converter = new TxcriptTransferProvider();
		if (!(await converter.canTransfer(source.agent, presetId)))
			return refused("native_unavailable");
	}
	const move = (focus: boolean) => moveNow(ctx, source, prepared, input, focus);
	if (!terminalId || !isAnswering(ctx, source))
		return move(false).catch(refused);
	// A copy made during an answer ends with a command that never finished,
	// and the new agent could run it again.
	void afterAnswer(ctx, { ...source, terminalId }, () => move(true))
		.catch((error) => {
			console.warn("[fork-chats] a chat did not move", error);
			return sendToAgent({
				db: ctx.db,
				eventBus: ctx.eventBus,
				terminalAgentStore: ctx.terminalAgentStore,
				chatRuntime: () => ctx.runtime.chat?.(),
				workspaceId,
				terminalId,
				submit: true,
				text: `Paradev++ could not move this chat to ${agent}: ${reasonOf(error)}. Tell the user.${
					input.asText
						? ""
						: ` A new chat with these messages as text is still possible, with: paradev fork-chats move --to ${presetId} --as-text. Ask before you do it.`
				}`,
			});
		})
		.catch((error) =>
			console.warn("[fork-chats] could not tell the chat", error),
		);
	return { state: "scheduled", agent };
}
