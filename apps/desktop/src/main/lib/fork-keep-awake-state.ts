import { agentStatusFromEvent } from "@superset/shared/agent-status";

export const FORK_KEEP_AWAKE_MODES = ["off", "agents", "always"] as const;
export type ForkKeepAwakeMode = (typeof FORK_KEEP_AWAKE_MODES)[number];
export const FORK_KEEP_AWAKE_DEFAULT_MODE: ForkKeepAwakeMode = "agents";

// A turn that stops without a Stop hook (crash, killed CLI) must not hold the Mac awake forever.
export const FORK_KEEP_AWAKE_STALE_TURN_MS = 3 * 60 * 60_000;

export const FORK_KEEP_AWAKE_FAILED_READS = 4;

export interface ForkKeepAwakeBinding {
	/** Set for a chat, whose host drops the binding when its agent dies. */
	chatSessionId?: string;
	lastEventType: string;
	lastEventAt: number;
}

export function parseForkKeepAwakeMode(raw: string | null): ForkKeepAwakeMode {
	if (!raw) return FORK_KEEP_AWAKE_DEFAULT_MODE;
	try {
		const mode = (JSON.parse(raw) as { mode?: unknown }).mode;
		return (
			FORK_KEEP_AWAKE_MODES.find((known) => known === mode) ??
			FORK_KEEP_AWAKE_DEFAULT_MODE
		);
	} catch {
		return FORK_KEEP_AWAKE_DEFAULT_MODE;
	}
}

export function isAnyAgentWorking(
	bindings: readonly ForkKeepAwakeBinding[],
	now: number,
): boolean {
	return bindings.some(
		(binding) =>
			agentStatusFromEvent(binding.lastEventType) === "working" &&
			(binding.chatSessionId !== undefined ||
				now - binding.lastEventAt < FORK_KEEP_AWAKE_STALE_TURN_MS),
	);
}

export interface ForkAgentsWorking {
	working: boolean;
	failedReads: number;
}

/** Null marks a host that did not answer; it keeps the last answer for a few polls. */
export function nextAgentsWorking(
	previous: ForkAgentsWorking,
	reads: readonly (readonly ForkKeepAwakeBinding[] | null)[],
	now: number,
): ForkAgentsWorking {
	const failedReads = reads.includes(null) ? previous.failedReads + 1 : 0;
	const answered = reads.flatMap((bindings) => bindings ?? []);
	const keep =
		failedReads > 0 &&
		failedReads <= FORK_KEEP_AWAKE_FAILED_READS &&
		previous.working;
	return { working: isAnyAgentWorking(answered, now) || keep, failedReads };
}

export function shouldKeepAwake(
	mode: ForkKeepAwakeMode,
	agentsWorking: boolean,
): boolean {
	if (mode === "always") return true;
	if (mode === "agents") return agentsWorking;
	return false;
}
