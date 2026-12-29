export interface ForkChatSource {
	agentId: string;
	agentSessionId: string;
	startedAt: number;
}

export interface ForkTerminalBinding {
	agentId: string;
	agentSessionId?: string;
	startedAt: number;
	lastEventType: string;
	endedAt?: number;
	chatSessionId?: string;
	queuedPrompts?: number;
	subagents?: readonly unknown[];
	backgroundTasks?: readonly unknown[];
}

export function forkChatSource(
	binding?: ForkTerminalBinding,
): ForkChatSource | undefined {
	if (
		!binding?.agentSessionId ||
		binding.endedAt != null ||
		binding.chatSessionId
	)
		return;
	const { agentId, agentSessionId, startedAt } = binding;
	return { agentId, agentSessionId, startedAt };
}

export function canResumeTerminalChat(
	binding: ForkTerminalBinding | undefined,
	expected: ForkChatSource,
): boolean {
	const current = forkChatSource(binding);
	return Boolean(
		binding &&
			current &&
			current.agentId === expected.agentId &&
			current.agentSessionId === expected.agentSessionId &&
			current.startedAt === expected.startedAt &&
			(binding.lastEventType === "Attached" ||
				binding.lastEventType === "Stop" ||
				binding.lastEventType === "Failed") &&
			!binding.queuedPrompts &&
			!binding.subagents?.length &&
			!binding.backgroundTasks?.length,
	);
}
