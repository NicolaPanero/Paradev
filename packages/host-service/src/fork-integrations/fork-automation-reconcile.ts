import { and, eq, inArray } from "drizzle-orm";
import { forkAutomationAttempts } from "../db/fork-schema";
import { listLiveTerminalSessions } from "../terminal/terminal";
import {
	findResumedSuccessorTerminalId,
	getTerminalAgentBinding,
} from "../terminal-agents/persistence";
import type { HostServiceContext } from "../types";
import { getLocalWorkspace } from "../workspaces/local-workspace-store";
import {
	FORK_AUTOMATION_ACTIVE_STATES,
	forkAutomationRules,
} from "./fork-automation-engine";
import {
	type ForkVerifier,
	forkAutomationLifecycle,
	forkRunVerification,
} from "./fork-automation-lifecycle";

type Ctx = Pick<HostServiceContext, "db" | "organizationId">;

/** What the host knows about the agents and terminals of automation runs. */
export interface ForkAgentWatch {
	startedAt: number;
	agent: (
		terminalId: string,
	) => { eventType: string; occurredAt: number; chat: boolean } | undefined;
	ended: (terminalId: string) => boolean;
	successor: (workspaceId: string, terminalId: string) => string | undefined;
	archived: (workspaceId: string) => boolean;
	terminals: () => Promise<Set<string>>;
	/** First time each terminal was found without an agent. */
	missing: Map<string, number>;
}

const MISSING_GRACE_MS = 60_000;
const QUIET_AFTER_RESTART_MS = 15 * 60_000;
/** Time a chat has to report the turn it was just asked for. */
const NEW_TURN_MS = 60_000;

export function forkAgentWatch(ctx: HostServiceContext): ForkAgentWatch {
	const store = ctx.terminalAgentStore;
	return {
		startedAt: Date.now(),
		missing: new Map(),
		agent: (terminalId) => {
			const binding = store.getChatOrTerminalAgent(terminalId);
			return binding && binding.endedAt === undefined
				? {
						eventType: binding.lastEventType,
						occurredAt: binding.lastEventAt,
						chat: store.hasChat(terminalId),
					}
				: undefined;
		},
		ended: (terminalId) =>
			getTerminalAgentBinding(ctx.db, terminalId)?.endedAt !== undefined,
		successor: (workspaceId, terminalId) =>
			findResumedSuccessorTerminalId(ctx.db, workspaceId, terminalId),
		archived: (workspaceId) =>
			!!getLocalWorkspace(ctx.db, workspaceId)?.archivedAt,
		terminals: async () =>
			new Set(
				(await listLiveTerminalSessions(ctx.db)).map(
					(session) => session.terminalId,
				),
			),
	};
}

function activeRuns(ctx: Ctx) {
	const active = ctx.db
		.select()
		.from(forkAutomationAttempts)
		.where(inArray(forkAutomationAttempts.state, FORK_AUTOMATION_ACTIVE_STATES))
		.all();
	if (active.length === 0) return [];
	const rules = new Set(forkAutomationRules(ctx).map((rule) => rule.id));
	return active.flatMap(({ terminalId, ...run }) =>
		terminalId && rules.has(run.ruleId) ? [{ ...run, terminalId }] : [],
	);
}

/** Runs whose agent survived a restart of the host. */
export async function forkLiveRunIds(
	ctx: Ctx,
	watch: ForkAgentWatch,
): Promise<Set<string>> {
	const live = new Set<string>();
	let terminals: Set<string> | undefined;
	for (const run of activeRuns(ctx)) {
		const agent = watch.agent(run.terminalId);
		if (agent?.chat) {
			// A chat the shutdown cut off is restored as stopped, with its work not done.
			if (agent.eventType !== "Stop") live.add(run.id);
			continue;
		}
		if (watch.ended(run.terminalId)) continue;
		terminals ??= await watch.terminals();
		if (terminals.has(run.terminalId)) live.add(run.id);
	}
	return live;
}

/**
 * Lifecycle events alone can leave a run "in progress": a stop made by the user
 * sends none, and a closed session or an archived workspace says nothing.
 * Returns how many runs stopped holding a slot.
 */
export async function forkReconcileAutomations(
	ctx: Ctx,
	watch: ForkAgentWatch,
	now: number,
	verify: ForkVerifier = forkRunVerification,
): Promise<number> {
	let released = 0;
	let terminals: Set<string> | undefined;
	const update = (
		id: string,
		values: Partial<typeof forkAutomationAttempts.$inferInsert>,
	) =>
		ctx.db
			.update(forkAutomationAttempts)
			.set({ ...values, updatedAt: now })
			.where(
				and(
					eq(forkAutomationAttempts.id, id),
					inArray(forkAutomationAttempts.state, FORK_AUTOMATION_ACTIVE_STATES),
				),
			)
			.run().changes;
	const release = (id: string, error: string) => {
		released += update(id, { state: "unknown", error });
	};
	const runs = activeRuns(ctx);
	const tracked = new Set(runs.map((run) => run.terminalId));
	for (const id of watch.missing.keys())
		if (!tracked.has(id)) watch.missing.delete(id);

	for (const run of runs) {
		const { terminalId, workspaceId } = run;
		if (workspaceId && watch.archived(workspaceId)) {
			release(run.id, "The workspace was archived during this run.");
			continue;
		}
		const agent = watch.agent(terminalId);
		if (agent) {
			watch.missing.delete(terminalId);
			if (
				run.continueTerminalId &&
				agent.occurredAt < run.updatedAt &&
				now - run.updatedAt < NEW_TURN_MS
			)
				continue;
			if (agent.eventType === "Stop" || agent.eventType === "Failed") {
				void forkAutomationLifecycle(
					ctx,
					{
						workspaceId: workspaceId ?? "",
						terminalId,
						eventType: agent.eventType,
						occurredAt: now,
					},
					verify,
				)?.catch((error) =>
					console.warn("[fork-automations] verification failed", error),
				);
				released++;
			} else if (
				!agent.chat &&
				run.state === "running" &&
				agent.occurredAt < watch.startedAt &&
				now - watch.startedAt >= QUIET_AFTER_RESTART_MS
			)
				release(
					run.id,
					"The agent has sent no news since Paradev restarted. Check the workspace.",
				);
			continue;
		}
		const successor = workspaceId
			? watch.successor(workspaceId, terminalId)
			: undefined;
		if (successor) {
			update(run.id, { terminalId: successor });
			continue;
		}
		if (!watch.ended(terminalId)) {
			terminals ??= await watch.terminals();
			if (terminals.has(terminalId)) {
				watch.missing.delete(terminalId);
				continue;
			}
		}
		const since = watch.missing.get(terminalId) ?? now;
		watch.missing.set(terminalId, since);
		if (now - since >= MISSING_GRACE_MS)
			release(
				run.id,
				"The agent session closed before it reported that it was done.",
			);
	}
	return released;
}
