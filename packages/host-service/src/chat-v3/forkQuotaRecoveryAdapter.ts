import type { Decision, Turn, UserContent } from "@superset/chat/protocol";
import {
	type AdapterEvent,
	type DiscoverNativeSessionsInput,
	EventQueue,
	type HarnessAdapter,
	type HarnessStartOptions,
} from "@superset/chat-runtime";
import { accountQuotaState } from "@superset/shared/fork-account-usage";
import type { SessionAccount } from "../trpc/router/usage/session-account/session-account";
import type { UsageAccount } from "../trpc/router/usage/types";
import {
	hasUnreadRecoveryAccount,
	isAccountQuotaFailure,
	isClaudeQuotaMessage,
	nextRecoveryCheckAt,
	RECOVERY_READ_RETRIES,
	RECOVERY_READ_RETRY_MS,
	recoveryBlockedUntil,
	recoveryEmailKey,
	recoveryResetAt,
	recoveryWindowMs,
	suggestedRecoveryAccount,
} from "./forkQuotaRecoveryPolicy";
import type {
	RecoverySettings,
	RecoveryStatus,
	RecoveryStopReason,
} from "./forkQuotaRecoveryStore";

export type RecoveryDependencies = {
	agent?: "claude" | "codex";
	create(selection: string | null | undefined): HarnessAdapter;
	onInitialReady?(nativeSessionId: string): void;
	settings(): RecoverySettings;
	account(): SessionAccount | undefined;
	/** `others`: also renew the lapsed logins the chat could move to. */
	quota(others: boolean): Promise<UsageAccount[]>;
	move(sessionId: string, selection: string | null): Promise<void>;
	selected(selection: string | null, nativeId: string): void;
	status(status: RecoveryStatus): void;
	onDispose?(): void;
	validate?(): Promise<boolean>;
	now?: () => number;
	wait?: (ms: number, signal: AbortSignal) => Promise<void>;
};
const CONTINUE: UserContent[] = [
	{
		type: "text",
		text: "Continue the interrupted task from where it stopped. Check the work already completed before taking further actions; do not repeat completed steps.",
	},
];
const WAIT_STEP_MS = 60_000;
const pause = (ms: number, signal: AbortSignal) =>
	new Promise<void>((resolve) => {
		const finish = () => {
			clearTimeout(timer);
			signal.removeEventListener("abort", finish);
			resolve();
		};
		const timer = setTimeout(finish, ms);
		timer.unref?.();
		if (signal.aborted) finish();
		else signal.addEventListener("abort", finish, { once: true });
	});
/** Short steps against the clock: one long timer stops while the computer sleeps. */
const wait = async (ms: number, signal: AbortSignal) => {
	const until = Date.now() + ms;
	while (!signal.aborted && Date.now() < until)
		await pause(Math.min(WAIT_STEP_MS, until - Date.now()), signal);
};

/** Runs on the host, including while the pane is closed. The public runtime
 * session and its journal stay put; only the proprietary ACP worker changes. */
export class ForkQuotaRecoveryAdapter implements HarnessAdapter {
	private queue = new EventQueue();
	private child: HarnessAdapter;
	private startOptions!: HarnessStartOptions;
	private nativeId?: string;
	private model?: string;
	private mode?: string;
	private selection: string | null | undefined;
	private heldTurn?: Turn;
	private attempts = 0;
	private blocked = new Map<string, number>();
	private abort?: AbortController;
	private disposed = false;
	private restarting = false;
	private ready = false;
	private pendingContinue = false;
	private cancelled = false;
	private failureAt = 0;
	private activeBackground = false;
	private workerStopped = false;
	private targetEmail?: string | null;
	private unavailable = false;
	private recoveryOption: keyof RecoverySettings = "switchAccounts";
	// One failed turn, scoped to this live worker and its captured login. Never
	// resurrect an old task after a new prompt, Stop, or a session/account change.
	private quotaFailure?: {
		turn: Turn;
		at: number;
		nativeId: string;
		identity: string;
		selection: string | null;
	};
	private recoveringQuota = false;
	private recovery: Promise<boolean> | undefined;
	private readonly childStops = new WeakMap<HarnessAdapter, Promise<void>>();
	private lastAgentText = "";
	private waitingForQuota = false;
	constructor(
		private deps: RecoveryDependencies,
		selection?: string | null,
	) {
		this.selection = selection;
		this.child = deps.create(selection);
	}
	start(options: HarnessStartOptions) {
		this.startOptions = options;
		this.nativeId = options.resume?.harnessSessionId;
		this.model = options.modelId;
		this.mode = options.modeId;
		void this.consume(this.child, options);
		return this.queue.iterable();
	}
	private now() {
		return this.deps.now?.() ?? Date.now();
	}
	private continueAfterQuota(child: HarnessAdapter) {
		child.prompt(CONTINUE);
		this.queue.push({ kind: "session", session: { usageLimit: undefined } });
		this.deps.status({ phase: "idle" });
	}
	/** The worker started on another login than the one the chat saved. */
	accountReplaced(selection: string | null, text: string) {
		this.selection = selection;
		const at = this.now();
		const turnId = crypto.randomUUID();
		this.queue.push({
			kind: "turn",
			turn: {
				id: turnId,
				status: "completed",
				startedAtMs: at,
				completedAtMs: at,
			},
		});
		this.queue.push({
			kind: "item",
			item: {
				id: crypto.randomUUID(),
				kind: "notice",
				noticeKind: "info",
				text,
				startedAtMs: at,
				completedAtMs: at,
			},
			turnId,
		});
	}
	changed() {
		const failure = this.quotaFailure,
			account = this.deps.account(),
			settings = this.deps.settings();
		if (this.waitingForQuota || !settings[this.recoveryOption])
			this.abort?.abort();
		if (
			!failure ||
			this.recoveringQuota ||
			this.restarting ||
			this.disposed ||
			this.cancelled ||
			(!settings.switchAccounts && !settings.resumeAtReset) ||
			failure.nativeId !== this.nativeId ||
			account?.identity !== failure.identity ||
			account?.selection !== failure.selection ||
			this.now() - failure.at >= recoveryWindowMs(settings)
		)
			return;
		this.quotaFailure = undefined;
		void this.recover(failure.turn, failure.at, true).then((recovered) => {
			if (recovered || this.disposed) return;
			this.emit({ kind: "turn", turn: failure.turn });
			this.queue.push({ kind: "session", session: { status: "idle" } });
		});
	}
	private emit(event: AdapterEvent) {
		if (this.heldTurn && event.kind === "turn")
			event = {
				...event,
				turn: {
					...event.turn,
					id: this.heldTurn.id,
					startedAtMs: this.heldTurn.startedAtMs,
				},
			};
		if (this.heldTurn && event.kind === "item")
			event = { ...event, turnId: this.heldTurn.id };
		this.queue.push(event);
	}
	private async consume(child: HarnessAdapter, options: HarnessStartOptions) {
		let onInitialReady = this.restarting ? undefined : this.deps.onInitialReady;
		try {
			for await (const event of child.start(options)) {
				if (this.disposed || child !== this.child) break;
				if (event.kind === "session") {
					if (event.session.status === "dead") this.quotaFailure = undefined;
					this.nativeId = event.session.harnessSessionId ?? this.nativeId;
					if (
						event.session.status === "idle" &&
						event.session.harnessSessionId
					) {
						if (onInitialReady) {
							const account = this.deps.account();
							if (
								account?.credentialKind === "subscription" &&
								account.agent === this.deps.agent
							)
								this.selection = account.selection;
							onInitialReady(event.session.harnessSessionId);
							onInitialReady = undefined;
						}
					}
					this.model = event.session.modelId ?? this.model;
					this.mode = event.session.modeId ?? this.mode;
					if (event.session.backgroundTasks)
						this.activeBackground = event.session.backgroundTasks.length > 0;
					if (this.restarting && !this.ready) {
						if (event.session.status === "dead") {
							this.failRecovery();
							this.queue.push(event);
							continue;
						}
						if (event.session.status !== "idle") continue;
						if (
							this.pendingContinue &&
							(this.cancelled || !this.deps.settings()[this.recoveryOption])
						) {
							this.pendingContinue = false;
							if (this.heldTurn)
								this.queue.push({
									kind: "turn",
									turn: {
										...this.heldTurn,
										status: "interrupted",
										completedAtMs: this.now(),
									},
								});
							this.heldTurn = undefined;
							this.deps.status({ phase: "idle" });
						}
						if (this.pendingContinue) {
							const account = this.deps.account();
							if (
								!account ||
								account.credentialKind !== "subscription" ||
								account.agent !== (this.deps.agent ?? "claude") ||
								(this.targetEmail && account.email !== this.targetEmail)
							) {
								this.unavailable = true;
								this.failRecovery();
								this.queue.push({
									kind: "session",
									session: { status: "dead" },
								});
								await this.stopChild(child);
								break;
							}
							this.deps.selected(account.selection, this.nativeId ?? "");
						}
						this.ready = true;
						this.restarting = false;
						this.emit({
							...event,
							session: {
								...event.session,
								status: this.pendingContinue ? "running" : "idle",
							},
						});
						// Bootstrap applies the saved model/mode after its idle notification.
						// prompt() waits for those selection round trips in the official adapter.
						if (this.pendingContinue) {
							this.pendingContinue = false;
							this.continueAfterQuota(child);
						}
						continue;
					}
				}
				if (this.restarting && !this.ready) {
					if (
						event.kind === "item" &&
						event.item.kind === "notice" &&
						event.item.noticeKind === "error"
					)
						this.emit(event);
					continue;
				}
				if (event.kind === "item" && event.item.kind === "agent_message")
					this.lastAgentText = String(event.item.text ?? "");
				const quotaTurn =
					event.kind === "turn" ? this.quotaFailedTurn(event.turn) : undefined;
				if (event.kind === "turn" && event.turn.status !== "running")
					this.lastAgentText = "";
				if (quotaTurn) {
					const account = this.deps.account();
					this.quotaFailure =
						this.nativeId && account?.credentialKind === "subscription"
							? {
									turn: quotaTurn,
									at: this.now(),
									nativeId: this.nativeId,
									identity: account.identity,
									selection: account.selection,
								}
							: undefined;
					if (await this.recover(quotaTurn)) {
						this.quotaFailure = undefined;
						if (child !== this.child) break;
						continue;
					}
				} else if (event.kind === "turn") {
					this.quotaFailure = undefined;
				}
				this.emit(event);
				if (event.kind === "turn" && event.turn.status !== "running") {
					this.heldTurn = undefined;
					this.attempts = 0;
					this.blocked.clear();
					if (!quotaTurn) this.deps.status({ phase: "idle" });
				}
			}
		} catch {
			this.failRecovery();
			this.queue.push({ kind: "session", session: { status: "dead" } });
		}
	}
	private quotaFailedTurn(turn: Turn): Turn | undefined {
		const agent = this.deps.agent ?? "claude";
		if (turn.status === "failed" && isAccountQuotaFailure(agent, turn.error))
			return turn;
		if (
			turn.status === "completed" &&
			agent === "claude" &&
			isClaudeQuotaMessage(this.lastAgentText)
		)
			return {
				...turn,
				status: "failed",
				error: { message: this.lastAgentText.trim() },
			};
		return undefined;
	}
	private failRecovery() {
		if (this.heldTurn)
			this.queue.push({
				kind: "turn",
				turn: { ...this.heldTurn, status: "failed", completedAtMs: this.now() },
			});
		this.heldTurn = undefined;
		this.pendingContinue = false;
		this.restarting = false;
		this.stopped("failed");
	}
	private stopped(reason?: RecoveryStopReason) {
		this.deps.status({ phase: "stopped", ...(reason ? { reason } : {}) });
	}
	private async recover(
		turn: Turn,
		failureAt = this.now(),
		alreadyFailed = false,
	): Promise<boolean> {
		if (this.recoveringQuota) return false;
		this.recoveringQuota = true;
		try {
			this.recovery = this.recoverQuota(turn, failureAt, alreadyFailed);
			return await this.recovery;
		} catch {
			return false;
		} finally {
			this.recoveringQuota = false;
		}
	}
	private async recoverQuota(
		turn: Turn,
		failureAt: number,
		alreadyFailed: boolean,
	): Promise<boolean> {
		const settings = this.deps.settings(),
			account = this.deps.account();
		if (
			(!settings.switchAccounts && !settings.resumeAtReset) ||
			!this.nativeId ||
			!account ||
			account.credentialKind !== "subscription" ||
			account.agent !== (this.deps.agent ?? "claude") ||
			(this.activeBackground && !settings.resumeAtReset) ||
			this.disposed
		)
			return false;
		if (this.attempts >= 4) {
			this.stopped("attempts");
			return false;
		}
		this.cancelled = false;
		this.recoveryOption = settings.switchAccounts
			? "switchAccounts"
			: "resumeAtReset";
		this.workerStopped = false;
		this.failureAt = failureAt;
		this.heldTurn ??= {
			...turn,
			status: "running",
			completedAtMs: undefined,
			error: undefined,
		};
		if (alreadyFailed) {
			this.queue.push({ kind: "turn", turn: this.heldTurn });
			this.queue.push({ kind: "session", session: { status: "running" } });
		}
		this.selection = account.selection;
		const identity = account.identity;
		let reason: RecoveryStopReason = "failed";
		let readRetries = 0;
		this.abort = new AbortController();
		try {
			this.deps.status({ phase: "waiting" });
			let rows = await this.deps.quota(settings.switchAccounts).catch(() => []);
			const failed = rows.find(
				(a) =>
					a.agent === (this.deps.agent ?? "claude") &&
					a.selection === this.selection &&
					a.credentialKind === "subscription",
			);
			const blockedUntil = recoveryResetAt(failed, failureAt, this.model);
			if (failed) this.blocked.set(failed.accountKey, blockedUntil);
			const emailKey = recoveryEmailKey(account.email ?? failed?.email);
			if (emailKey) this.blocked.set(emailKey, blockedUntil);
			while (!this.disposed && !this.cancelled) {
				const prefs = this.deps.settings(),
					live = this.deps.account(),
					expires = failureAt + recoveryWindowMs(prefs);
				if (this.now() >= expires) {
					reason = "too_late";
					break;
				}
				if (
					!live ||
					live.identity !== identity ||
					live.selection !== account.selection ||
					live.credentialKind !== "subscription" ||
					(!prefs.switchAccounts && !prefs.resumeAtReset)
				) {
					reason = "account_changed";
					break;
				}
				const now = this.now();
				const canSwitch = prefs.switchAccounts && !this.activeBackground;
				const others: Parameters<typeof suggestedRecoveryAccount> = [
					rows.filter(
						(a) =>
							!recoveryBlockedUntil(a, this.blocked) ||
							a.fetchedAt.getTime() > this.failureAt,
					),
					this.selection ?? null,
					this.model,
					this.blocked,
					now,
					this.deps.agent ?? "claude",
					account.email,
				];
				const other = canSwitch
					? suggestedRecoveryAccount(...others)
					: undefined;
				const own = rows.find(
					(a) =>
						a.agent === (this.deps.agent ?? "claude") &&
						a.selection === this.selection &&
						a.credentialKind === "subscription",
				);
				const readyOwn =
					prefs.resumeAtReset &&
					own &&
					own.fetchedAt.getTime() > this.failureAt &&
					(recoveryBlockedUntil(own, this.blocked) ||
						recoveryResetAt(undefined, failureAt, this.model)) <= now &&
					accountQuotaState(own, this.model, now).reason === "ready";
				const target = other ?? (readyOwn ? own : undefined);
				if (target) {
					if (this.deps.validate && !(await this.deps.validate())) break;
					if (!other && this.activeBackground) {
						if (this.cancelled || !this.deps.settings().resumeAtReset) break;
						this.attempts++;
						this.continueAfterQuota(this.child);
						return true;
					}
					if (this.abort.signal.aborted) this.abort = new AbortController();
					this.deps.status({
						phase: "switching",
						accountLabel: target.email ?? target.sourceLabel,
					});
					const old = this.child;
					await this.stopChild(old);
					this.workerStopped = true;
					if (
						this.disposed ||
						this.cancelled ||
						this.abort.signal.aborted ||
						!this.deps.settings()[other ? "switchAccounts" : "resumeAtReset"]
					) {
						return this.restoreAfterFailedSwitch(turn);
					}
					if (other) await this.deps.move(this.nativeId, target.selection);
					if (this.disposed || this.cancelled || this.abort.signal.aborted) {
						return this.restoreAfterFailedSwitch(turn);
					}
					this.targetEmail = target.email;
					this.selection = target.selection;
					this.attempts++;
					this.restarting = true;
					this.ready = false;
					this.pendingContinue = true;
					this.recoveryOption = other ? "switchAccounts" : "resumeAtReset";
					this.child = this.deps.create(target.selection);
					this.activeBackground = false;
					this.queue.push({
						kind: "session",
						session: { backgroundTasks: [] },
					});
					void this.consume(this.child, {
						...this.startOptions,
						modeId: this.mode,
						modelId: this.model,
						resume: { harnessSessionId: this.nativeId },
						fork: undefined,
						strictResume: true,
					});
					return true;
				}
				if (!prefs.resumeAtReset) {
					reason = "no_account";
					if (
						!canSwitch ||
						readRetries >= RECOVERY_READ_RETRIES ||
						!hasUnreadRecoveryAccount(...others)
					)
						break;
					readRetries++;
				}
				const candidates = rows.filter(
					(a) =>
						a.agent === (this.deps.agent ?? "claude") &&
						a.credentialKind === "subscription" &&
						(canSwitch || a.selection === this.selection),
				);
				const nextCheckAt = prefs.resumeAtReset
					? nextRecoveryCheckAt(candidates, this.blocked, now, this.model)
					: now + RECOVERY_READ_RETRY_MS;
				if (nextCheckAt >= expires) {
					reason = "too_late";
					break;
				}
				this.deps.status({ phase: "waiting", nextCheckAt });
				this.waitingForQuota = true;
				try {
					await (this.deps.wait ?? wait)(nextCheckAt - now, this.abort.signal);
				} finally {
					this.waitingForQuota = false;
				}
				if (this.disposed) return true;
				if (this.cancelled) break;
				if (this.abort.signal.aborted) this.abort = new AbortController();
				rows = await this.deps.quota(canSwitch).catch(() => []);
			}
		} catch {
			/* Preserve the failed turn; never fall back to another credential. */
		}
		if (this.disposed) return true;
		if (this.workerStopped) return this.restoreAfterFailedSwitch(turn);
		this.heldTurn = undefined;
		this.stopped(this.cancelled ? undefined : reason);
		return false;
	}
	private restoreAfterFailedSwitch(turn: Turn) {
		if (this.disposed) return true;
		this.child = this.deps.create(this.selection);
		this.restarting = true;
		this.ready = false;
		this.pendingContinue = false;
		// Put the failed turn back before accepting queued, already-authorized prompts.
		// The replacement worker queues them until the original login has loaded.
		this.emit({ kind: "turn", turn });
		this.heldTurn = undefined;
		this.stopped(this.cancelled ? undefined : "failed");
		void this.consume(this.child, {
			...this.startOptions,
			modeId: this.mode,
			modelId: this.model,
			resume: { harnessSessionId: this.nativeId ?? "" },
			fork: undefined,
			strictResume: true,
		});
		return true;
	}
	prompt(content: UserContent[]) {
		this.quotaFailure = undefined;
		this.cancelled = false;
		if (this.unavailable) throw new Error("source_account_unverified");
		this.deps.status({ phase: "idle" });
		this.attempts = 0;
		this.blocked.clear();
		this.child.prompt(content);
	}
	cancelTurn() {
		this.quotaFailure = undefined;
		this.cancelled = true;
		this.abort?.abort();
		this.child.cancelTurn();
	}
	respondToApproval(id: string, decision: Decision) {
		this.child.respondToApproval(id, decision);
	}
	setMode(mode: string) {
		this.quotaFailure = undefined;
		this.cancelled = true;
		this.mode = mode;
		this.changed();
		return this.child.setMode(mode);
	}
	startSelections() {
		return this.child.startSelections?.() ?? Promise.resolve({});
	}
	async setConfigOption(id: string, value: string) {
		this.quotaFailure = undefined;
		this.cancelled = true;
		this.changed();
		return (await this.child.setConfigOption?.(id, value)) ?? false;
	}
	canSteer() {
		return !this.heldTurn && (this.child.canSteer?.() ?? false);
	}
	steer(content: UserContent[]) {
		return this.child.steer?.(content) ?? Promise.resolve(false);
	}
	forkOptions() {
		return { accountSelection: this.selection };
	}
	canFork(cut?: { upToMessageId: string }) {
		return this.child.canFork?.(cut) ?? false;
	}
	steerSubagent(taskId: string, content: UserContent[]) {
		return (
			this.child.steerSubagent?.(taskId, content) ?? Promise.resolve(false)
		);
	}
	backgroundSubagent(taskId: string) {
		return this.child.backgroundSubagent?.(taskId) ?? Promise.resolve(false);
	}
	discoverSessions(input: DiscoverNativeSessionsInput) {
		return (
			this.child.discoverSessions?.(input) ??
			Promise.resolve({ supported: false, sessions: [] })
		);
	}
	contextBreakdown() {
		return this.child.contextBreakdown?.() ?? Promise.resolve(null);
	}
	stopBackgroundTask(id: string) {
		return this.child.stopBackgroundTask?.(id) ?? Promise.resolve(false);
	}
	private stopChild(child: HarnessAdapter): Promise<void> {
		const previous = this.childStops.get(child);
		if (previous) return previous;
		const stopping = Promise.resolve().then(() => child.dispose());
		this.childStops.set(child, stopping);
		return stopping;
	}
	async dispose() {
		this.quotaFailure = undefined;
		this.disposed = true;
		this.abort?.abort();
		await this.stopChild(this.child);
		await this.recovery;
		this.queue.close();
		this.deps.onDispose?.();
	}
}
