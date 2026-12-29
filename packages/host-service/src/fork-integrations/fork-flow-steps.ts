import { randomUUID } from "node:crypto";
import type {
	ForkFlowChanges,
	ForkFlowConfig,
	ForkFlowReason,
	ForkFlowReport,
	ForkFlowReportKind,
	ForkFlowStep,
	ForkPullRequest,
	ForkTaskLink,
} from "@superset/shared/fork-integrations";
import { forkAutomationAttempts } from "../db/fork-schema";
import type { HostServiceContext } from "../types";
import type { ForkAutomationRule } from "./fork-automation-sources";
import {
	FORK_FLOW_BLOCK_REQUEST,
	forkFlowCheckRequest,
	forkFlowCommitRequest,
} from "./fork-flow-prompts";
import { forkFlowMessageReport, forkFlowReport } from "./fork-flow-report";
import {
	type ForkFlowChat,
	type ForkFlowData,
	type ForkFlowRun,
	forkCloseFlowAttempts,
	forkFlowAttempt,
	forkFlowNeedsTicket,
	forkSaveFlowRun,
	forkStepsAfter,
	forkStopFlow,
} from "./fork-flow-runs";

type Attempt = typeof forkAutomationAttempts.$inferSelect;

/** Time an agent has to write its result after its turn ended. */
const RESULT_GRACE_MS = 60_000;
/** The same, while it says that something still runs in the background. */
const BACKGROUND_LIMIT_MS = 10 * 60_000;
const PULL_REQUEST_READ_MS = 60_000;

export interface ForkFlowChatState {
	/** What the agent wrote since the prompt that has the code. */
	messages: string[];
	/** The agent works, or waits for something it started. */
	busy: boolean;
	/** Why its last turn failed, in the words of its provider. */
	error: string | null;
}

export interface ForkFlowDeps {
	now: () => number;
	stopped: () => boolean;
	/** Starts the agents that wait in the queue. */
	kick: () => void;
	chat: (
		chat: ForkFlowChat & { workspaceId: string },
		code: string,
	) => ForkFlowChatState;
	/** When a chat last reported something, if this host follows it. */
	heardAt: (terminalId: string) => number | null;
	interrupt: (terminalId: string) => void;
	worktree: (workspaceId: string) => string | null;
	head: (worktree: string) => Promise<string>;
	dirty: (worktree: string) => Promise<string[]>;
	changes: (worktree: string, base: string) => Promise<ForkFlowChanges>;
	check: (
		worktree: string,
		command: string,
		signal: AbortSignal,
	) => Promise<{ ok: boolean; output: string }>;
	findTicket: (flow: ForkFlow) => Promise<ForkTaskLink | null>;
	draftTicket: (
		flow: ForkFlow,
	) => Promise<{ summary: string; description: string }>;
	createTicket: (
		flow: ForkFlow,
		draft: { summary: string; description: string },
	) => Promise<ForkTaskLink>;
	openPullRequest: (flow: ForkFlow) => Promise<ForkPullRequest>;
	readPullRequest: (flow: ForkFlow) => Promise<ForkPullRequest | null>;
	mergePullRequest: (
		flow: ForkFlow,
		method: string | undefined,
	) => Promise<ForkPullRequest>;
}

export interface ForkFlow {
	run: ForkFlowRun;
	rule: ForkAutomationRule;
	config: ForkFlowConfig;
}

export interface ForkFlowEnv {
	ctx: Pick<HostServiceContext, "db">;
	deps: ForkFlowDeps;
	/** Aborts the check of a run that ended or changed. */
	signal: (runId: string) => AbortSignal;
	/** Checks of one project run one at a time. */
	inProject: <T>(projectId: string, work: () => Promise<T>) => Promise<T>;
	/** Last time the pull request or the chat of a run was read. */
	readAt: Map<string, number>;
}

export function forkFlowCode(attempt: Pick<Attempt, "id">): string {
	return attempt.id.slice(0, 8);
}

export function forkFlowError(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function save(
	env: ForkFlowEnv,
	flow: ForkFlow,
	patch: Parameters<typeof forkSaveFlowRun>[2],
): boolean {
	return !!forkSaveFlowRun(env.ctx, flow.run, patch, env.deps.now());
}

function stop(
	env: ForkFlowEnv,
	flow: ForkFlow,
	reason: ForkFlowReason,
	detail: string | null = null,
	data: Partial<ForkFlowData> = {},
): boolean {
	return !!forkStopFlow(
		env.ctx,
		flow.run,
		reason,
		detail,
		data,
		env.deps.now(),
	);
}

/** A paused flow goes on only where the user said so. */
export function forkFlowHeld(
	{ run, rule }: Pick<ForkFlow, "run" | "rule">,
	step: ForkFlowStep,
): boolean {
	return (
		(!rule.enabled || !!rule.options.pausedReason) &&
		!run.data.manual &&
		!run.data.approved.includes(step)
	);
}

/**
 * Goes to `step`, or to the next one that is not off, and waits for the user
 * when the flow asks before it. After the last one, the user has the last word.
 */
export function forkEnterFlowStep(
	env: ForkFlowEnv,
	flow: ForkFlow,
	step: ForkFlowStep,
	data: Partial<ForkFlowData> = {},
): boolean {
	const { run, config } = flow;
	const clear = { reason: null, detail: null };
	const next = [step, ...forkStepsAfter(step)].find(
		(candidate) => config.steps[candidate] !== "off",
	);
	if (!next) return save(env, flow, { ...clear, state: "ready", data });
	const approved = data.approved ?? run.data.approved;
	const waits = config.steps[next] === "ask" && !approved.includes(next);
	return save(env, flow, {
		...clear,
		// A run that waits still hears the chat of the step before.
		...(waits || next === "pull_request" ? {} : { attemptId: null }),
		step: next,
		state: waits ? "waiting" : "working",
		data: {
			...data,
			...(next === "verify"
				? {
						phase: "check" as const,
						repairs: 0,
						checks: undefined,
						reports: {
							...(data.reports ?? run.data.reports),
							review: undefined,
						},
					}
				: {}),
		},
	});
}

/** Queues a turn of an agent, which the automation limits then start. */
export function forkQueueFlowTurn(
	env: ForkFlowEnv,
	flow: ForkFlow,
	kind: ForkFlowReportKind,
	options: {
		/** What to ask in the chat of the step, instead of the whole step. */
		request?: string;
		/** The user asked for this turn. */
		manual?: boolean;
		patch?: Parameters<typeof forkSaveFlowRun>[2];
		asked?: boolean;
	} = {},
): boolean {
	const { run, config } = flow;
	const { ctx, deps } = env;
	const now = deps.now();
	const id = randomUUID();
	const { data, ...fields } = options.patch ?? {};
	const step = fields.step ?? run.step;
	const approved = data?.approved ?? run.data.approved;
	const chat =
		run.data.chats[kind] ??
		(kind === "implement" && !config.implementAgent
			? run.data.chats.analyze
			: undefined);
	const queued = ctx.db.transaction(() => {
		const saved = forkSaveFlowRun(
			ctx,
			run,
			{
				state: "working",
				reason: null,
				detail: null,
				...fields,
				attemptId: id,
				data: { ...data, ...(options.asked ? { asked: id } : {}) },
			},
			now,
		);
		if (!saved) return false;
		forkCloseFlowAttempts(ctx, run.id, now);
		ctx.db
			.insert(forkAutomationAttempts)
			.values({
				id,
				ruleId: run.ruleId,
				eventKey: run.eventKey,
				target: run.target,
				title: run.title,
				url: run.url,
				prompt: options.request ?? "",
				workspaceId: run.workspaceId,
				state: "queued",
				manual:
					options.manual || run.data.manual === true || approved.includes(step),
				flowRunId: run.id,
				flowTask: kind,
				continueTerminalId:
					options.request || kind === "implement"
						? (chat?.terminalId ?? null)
						: null,
				createdAt: now,
				updatedAt: now,
			})
			.run();
		return true;
	});
	if (queued) deps.kick();
	return queued;
}

type Found = { report: ForkFlowReport; mark: string };

function readChat(
	env: ForkFlowEnv,
	run: ForkFlowRun,
	attempt: Attempt,
): ForkFlowChatState {
	const saved = attempt.flowTask && run.data.chats[attempt.flowTask];
	const terminalId = attempt.terminalId ?? saved?.terminalId;
	return terminalId && run.workspaceId
		? env.deps.chat(
				{
					terminalId,
					sessionId: saved?.sessionId ?? null,
					workspaceId: run.workspaceId,
				},
				forkFlowCode(attempt),
			)
		: { messages: [], busy: false, error: null };
}

/** The result of the turn in progress, or whether waiting for it changed the run. */
function turnResult(
	env: ForkFlowEnv,
	flow: ForkFlow,
	attempt: Attempt,
): Found | boolean {
	const { run } = flow;
	switch (attempt.state) {
		case "queued":
		case "launching":
		case "running":
		case "waiting_input":
		case "verifying":
			return false;
		case "failed":
			if (attempt.nextAttemptAt !== null) return false;
			return stop(
				env,
				flow,
				attempt.terminalId ? "agent_failed" : "launch_failed",
				(attempt.terminalId && readChat(env, run, attempt).error) ||
					attempt.error,
			);
		case "agent_done":
		case "verified":
			break;
		default:
			return stop(env, flow, "to_check", attempt.error);
	}
	const kind = attempt.flowTask;
	if (!kind) return stop(env, flow, "to_check");
	const chat = readChat(env, run, attempt);
	const found = forkFlowReport(chat.messages, {
		kind,
		code: forkFlowCode(attempt),
	});
	if (found) return found;
	const quiet = env.deps.now() - attempt.updatedAt;
	if (quiet < (chat.busy ? BACKGROUND_LIMIT_MS : RESULT_GRACE_MS)) return false;
	if (run.data.asked !== attempt.id)
		return forkQueueFlowTurn(env, flow, kind, {
			request: FORK_FLOW_BLOCK_REQUEST,
			asked: true,
		});
	return stop(env, flow, "no_report", null, {
		reports: {
			...run.data.reports,
			[kind]: forkFlowMessageReport(chat.messages),
		},
	});
}

function worktreeOf(env: ForkFlowEnv, run: ForkFlowRun): string {
	const worktree = run.workspaceId && env.deps.worktree(run.workspaceId);
	if (!worktree) throw new Error("The workspace of this flow is not there");
	return worktree;
}

async function looseFiles(
	env: ForkFlowEnv,
	run: ForkFlowRun,
	worktree: string,
): Promise<string[]> {
	const known = new Set(run.data.dirty ?? []);
	return (await env.deps.dirty(worktree)).filter((file) => !known.has(file));
}

/** What changed since `commit` in a step that must not change anything. */
async function touched(
	env: ForkFlowEnv,
	run: ForkFlowRun,
	commit: string | undefined,
): Promise<string | null> {
	const worktree = worktreeOf(env, run);
	const files = await looseFiles(env, run, worktree);
	const head = await env.deps.head(worktree);
	const lines = [
		...(commit && head !== commit ? [`commit ${head.slice(0, 10)}`] : []),
		...files,
	];
	return lines.length ? lines.slice(0, 20).join("\n") : null;
}

async function afterAnalysis(
	env: ForkFlowEnv,
	flow: ForkFlow,
	{ report, mark }: Found,
): Promise<boolean> {
	const { run, config } = flow;
	const data = { reports: { ...run.data.reports, analyze: report }, mark };
	if (report.status === "needs_info" || report.status === "no_change")
		return stop(env, flow, report.status, null, data);
	const files = await touched(env, run, run.data.base);
	if (files) return stop(env, flow, "files_changed", files, data);
	const automatic =
		config.steps.implement === "auto" ||
		run.data.approved.includes("implement");
	if (automatic && !(report.status === "ready" && report.confidence === "high"))
		return stop(env, flow, "not_sure", null, data);
	return forkEnterFlowStep(env, flow, "implement", data);
}

/** Reads what the commits of the flow changed, or null without any. */
export async function forkReadFlowChanges(
	env: ForkFlowEnv,
	run: ForkFlowRun,
): Promise<ForkFlowChanges | null> {
	const worktree = worktreeOf(env, run);
	const { base } = run.data;
	if (!base || (await env.deps.head(worktree)) === base) return null;
	return env.deps.changes(worktree, base);
}

async function afterChange(
	env: ForkFlowEnv,
	flow: ForkFlow,
	{ report, mark }: Found,
): Promise<boolean> {
	const { run, config } = flow;
	const data = { reports: { ...run.data.reports, implement: report }, mark };
	if (report.status === "partial" || report.status === "blocked")
		return stop(env, flow, "not_finished", null, data);
	const loose = await looseFiles(env, run, worktreeOf(env, run));
	const repairs = run.data.repairs ?? 0;
	if (loose.length && repairs < config.checkTries)
		return forkQueueFlowTurn(env, flow, "implement", {
			request: forkFlowCommitRequest(loose),
			patch: { data: { ...data, repairs: repairs + 1 } },
		});
	const changes = await forkReadFlowChanges(env, run);
	if (loose.length || !changes)
		return stop(
			env,
			flow,
			"no_commits",
			loose.slice(0, 20).join("\n") || null,
			data,
		);
	if (run.step === "verify")
		return save(env, flow, { attemptId: null, data: { ...data, changes } });
	return forkEnterFlowStep(env, flow, "verify", { ...data, changes });
}

async function afterReview(
	env: ForkFlowEnv,
	flow: ForkFlow,
	{ report, mark }: Found,
): Promise<boolean> {
	const { run } = flow;
	const data = { reports: { ...run.data.reports, review: report }, mark };
	const files = await touched(env, run, run.data.changes?.head);
	if (files) return stop(env, flow, "files_changed", files, data);
	if (
		report.status !== "approved" ||
		report.findings.some((finding) => finding.blocking)
	)
		return stop(env, flow, "review_failed", null, data);
	return forkEnterFlowStep(env, flow, "pull_request", data);
}

const AFTER = {
	analyze: afterAnalysis,
	implement: afterChange,
	review: afterReview,
};

async function agentTurn(
	env: ForkFlowEnv,
	flow: ForkFlow,
	kind: ForkFlowReportKind,
): Promise<boolean> {
	const attempt = forkFlowAttempt(env.ctx, flow.run);
	if (!attempt) {
		forkQueueFlowTurn(env, flow, kind);
		return false;
	}
	const result = turnResult(env, flow, attempt);
	return typeof result === "boolean"
		? result
		: AFTER[attempt.flowTask ?? kind](env, flow, result);
}

async function ticketStep(env: ForkFlowEnv, flow: ForkFlow): Promise<boolean> {
	const { run, config } = flow;
	const { deps } = env;
	if (!forkFlowNeedsTicket(config, run.data))
		return forkEnterFlowStep(env, flow, "analyze");
	try {
		const found = run.data.sentry ? await deps.findTicket(flow) : null;
		if (found)
			return save(env, flow, {
				ticketId: found.taskId,
				data: { ticket: found },
			});
		if (!run.data.approved.includes("ticket")) {
			if (config.steps.ticket === "ask" || run.data.hold)
				return save(env, flow, {
					state: "waiting",
					data: { draft: run.data.draft ?? (await deps.draftTicket(flow)) },
				});
			if (forkFlowHeld(flow, "ticket")) return false;
		}
		if (run.data.ticketSent && !run.data.sentry)
			return stop(
				env,
				flow,
				"ticket_failed",
				"Paradev stopped while it created the ticket. Check in Jira if it is there before you try again.",
			);
		const draft = run.data.draft ?? (await deps.draftTicket(flow));
		const sent = forkSaveFlowRun(
			env.ctx,
			run,
			{ data: { draft, ticketSent: true } },
			deps.now(),
		);
		if (!sent) return true;
		flow.run = sent;
		const ticket = await deps.createTicket(flow, draft);
		return save(env, flow, {
			ticketId: ticket.taskId,
			data: { ticket, ticketSent: false },
		});
	} catch (error) {
		return stop(env, flow, "ticket_failed", forkFlowError(error));
	}
}

async function checkStep(env: ForkFlowEnv, flow: ForkFlow): Promise<boolean> {
	const { run, rule, config } = flow;
	const command = config.checkCommand?.trim();
	if (!command) return save(env, flow, { data: { phase: "review" } });
	const worktree = worktreeOf(env, run);
	const signal = env.signal(run.id);
	const result = await env.inProject(rule.projectId, () =>
		signal.aborted
			? Promise.resolve({ ok: false, output: "" })
			: env.deps.check(worktree, command, signal),
	);
	if (signal.aborted) return false;
	const repairs = run.data.repairs ?? 0;
	const data = {
		checks: { command, ok: result.ok, output: result.output, repairs },
		dirty: await env.deps.dirty(worktree),
	};
	if (result.ok) return save(env, flow, { data: { ...data, phase: "review" } });
	if (repairs >= config.checkTries)
		return stop(env, flow, "check_failed", null, data);
	forkQueueFlowTurn(env, flow, "implement", {
		request: forkFlowCheckRequest(command, result.output),
		patch: { data: { ...data, repairs: repairs + 1 } },
	});
	return false;
}

async function pullRequestStep(
	env: ForkFlowEnv,
	flow: ForkFlow,
): Promise<boolean> {
	if (forkFlowHeld(flow, "pull_request")) return false;
	try {
		const pullRequest = await env.deps.openPullRequest(flow);
		env.readAt.set(flow.run.id, env.deps.now());
		return save(env, flow, {
			state: "ready",
			reason: null,
			detail: null,
			data: { pullRequest },
		});
	} catch (error) {
		return stop(env, flow, "pull_request_failed", forkFlowError(error));
	}
}

async function followPullRequest(
	env: ForkFlowEnv,
	flow: ForkFlow,
): Promise<boolean> {
	const { run } = flow;
	const known = run.data.pullRequest;
	if (!known) return false;
	env.readAt.set(run.id, env.deps.now());
	const pullRequest = await env.deps.readPullRequest(flow).catch(() => null);
	if (
		!pullRequest ||
		(pullRequest.state === known.state &&
			pullRequest.isDraft === known.isDraft &&
			pullRequest.headCommit === known.headCommit)
	)
		return false;
	if (pullRequest.state === "closed")
		stop(env, flow, "pull_request_closed", null, { pullRequest });
	else
		save(env, flow, {
			state: pullRequest.state === "merged" ? "done" : "ready",
			data: { pullRequest },
		});
	return false;
}

/**
 * The user can go on in the chat of a run that waits or stopped. A new result
 * there counts like the one of the step.
 */
async function hearChat(env: ForkFlowEnv, flow: ForkFlow): Promise<boolean> {
	const { run } = flow;
	const attempt = forkFlowAttempt(env.ctx, run);
	const kind = attempt?.flowTask;
	if (!attempt?.terminalId || !kind) return false;
	const heardAt = env.deps.heardAt(attempt.terminalId);
	if (heardAt === null || heardAt <= (env.readAt.get(run.id) ?? 0))
		return false;
	const chat = readChat(env, run, attempt);
	if (chat.busy) return false;
	env.readAt.set(run.id, heardAt);
	const found = forkFlowReport(chat.messages, {
		kind,
		code: forkFlowCode(attempt),
	});
	if (!found || found.mark === run.data.mark) return false;
	const resumed = forkSaveFlowRun(
		env.ctx,
		run,
		{
			state: "working",
			step: kind === "analyze" ? "analyze" : run.step,
			reason: null,
			detail: null,
		},
		env.deps.now(),
	);
	return resumed ? AFTER[kind](env, { ...flow, run: resumed }, found) : true;
}

/** Whether a look at a run can find something to do, read from the run alone. */
export function forkFlowMayMove(env: ForkFlowEnv, run: ForkFlowRun): boolean {
	switch (run.state) {
		case "working":
			return true;
		case "ready":
			return (
				run.data.pullRequest?.state === "open" &&
				env.deps.now() - (env.readAt.get(run.id) ?? 0) >= PULL_REQUEST_READ_MS
			);
		case "waiting":
			return run.step === "implement";
		case "stopped":
			return run.step !== "ticket" && run.step !== "pull_request";
		default:
			return false;
	}
}

/**
 * Moves a run on as far as it can go now. Returns true when it changed, and
 * another call may move it further.
 */
export async function forkAdvanceFlow(
	env: ForkFlowEnv,
	flow: ForkFlow,
): Promise<boolean> {
	const { run } = flow;
	if (!forkFlowMayMove(env, run)) return false;
	if (run.state === "ready") return followPullRequest(env, flow);
	if (run.state === "waiting" || run.state === "stopped")
		return hearChat(env, flow);
	switch (run.step) {
		case "ticket":
			return ticketStep(env, flow);
		case "analyze":
		case "implement":
			return agentTurn(env, flow, run.step);
		case "verify":
			return run.data.phase === "review"
				? agentTurn(env, flow, "review")
				: run.attemptId
					? agentTurn(env, flow, "implement")
					: checkStep(env, flow);
		case "pull_request":
			return pullRequestStep(env, flow);
	}
}
