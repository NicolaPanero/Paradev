import { homedir } from "node:os";
import { join } from "node:path";
import type {
	HarnessAdapter,
	HarnessFactoryOptions,
} from "@superset/chat-runtime";
import type { HostDb } from "../db";
import { agentAccountOptions } from "../trpc/router/agents/account-selection";
import { getDefaultAccountSelections } from "../trpc/router/usage/default-account";
import { assertIsolatedAccount } from "../trpc/router/usage/fork-isolated-accounts";
import {
	type SessionAccount,
	validateSessionAccount,
} from "../trpc/router/usage/session-account/session-account";
import { chatAccountKey } from "./forkChatKeepsAccount";
import { moveClaudeSession } from "./forkMoveClaudeSession";
import { moveCodexSession } from "./forkMoveCodexSession";
import { ForkQuotaRecoveryAdapter } from "./forkQuotaRecoveryAdapter";
import {
	type RecoveryStatus,
	readRecovery,
	recoveryControllers,
	recoveryKey,
	writeRecovery,
} from "./forkQuotaRecoveryStore";
import { forkRecoverChatAccount } from "./forkRecoverChatAccount";
import { forkRecoveryQuota } from "./forkRecoveryQuota";
import { forkMoveToRelaunchAccount } from "./forkRelaunchAccount";
import { forkUsableChatAccount } from "./forkUsableChatAccount";

export function forkQuotaRecoveryHarness(
	db: HostDb,
	harness: string,
	options: HarnessFactoryOptions,
	worker: (
		selection: string | null | undefined,
		captured: (account: SessionAccount) => void,
		usable?: () => Promise<string | null | undefined>,
	) => HarnessAdapter,
	recoverAccount = forkRecoverChatAccount,
	relaunchOn = forkMoveToRelaunchAccount,
): HarnessAdapter {
	if (
		(harness !== "claude-acp" && harness !== "codex-acp") ||
		!options.terminalId
	)
		return worker(options.accountSelection, () => {});
	const agent = harness === "codex-acp" ? "codex" : "claude";
	const terminalId = options.terminalId;
	// A resumed chat can have both a new terminal id and a new journal id.
	const profileKey = (nativeId: string) => chatAccountKey(agent, nativeId);
	const remember = (selection: string | null, nativeSessionId: string) => {
		if (!nativeSessionId) return;
		writeRecovery(db, options.scopeId, profileKey(nativeSessionId), {
			hasSelection: true,
			nativeSessionId,
			accountSelection: selection,
		});
	};
	const nativeId = options.resume?.harnessSessionId;
	const saved = nativeId
		? readRecovery(db, options.scopeId, terminalId)
		: undefined;
	const pinned =
		nativeId && options.accountSelection === undefined
			? readRecovery(db, options.scopeId, profileKey(nativeId))
			: undefined;
	const savedSelection =
		saved?.hasSelection && saved.nativeSessionId === nativeId
			? saved.accountSelection
			: pinned?.hasSelection && pinned.nativeSessionId === nativeId
				? pinned.accountSelection
				: undefined;
	const manualRecovery = options.forkAccountRecovery;
	let preparingRecovery = manualRecovery;
	const relaunched = options.relaunchAccountKey !== undefined;
	let preparingRelaunch = relaunched;
	let account: SessionAccount | undefined;
	const usable = async (selection: string | null | undefined) => {
		const nativeSessionId = options.resume?.harnessSessionId;
		const result = await forkUsableChatAccount(selection, {
			validate: (candidate) => assertIsolatedAccount(agent, candidate),
			fallback: () => {
				const defaults = getDefaultAccountSelections(db);
				return agent === "codex"
					? defaults.codexHome
					: defaults.claudeConfigDir;
			},
			move: async (target) => {
				if (!nativeSessionId || typeof selection !== "string") return;
				if (agent === "codex") {
					await moveCodexSession({
						sessionId: nativeSessionId,
						sourceDir: selection,
						targetDir: target,
					}).catch((error: Error) => {
						if (error.message !== "session_not_found") throw error;
					});
					return;
				}
				const systemDir = join(homedir(), ".claude");
				await moveClaudeSession({
					sessionId: nativeSessionId,
					configDirs: (await agentAccountOptions(agent)).map(
						(option) => option.selection ?? systemDir,
					),
					targetDir: target,
				});
			},
		});
		if (!result.replaced) return result.selection;
		writeRecovery(db, options.scopeId, terminalId, {
			hasSelection: true,
			nativeSessionId: nativeSessionId ?? null,
			accountSelection: result.replaced.to,
		});
		const labels = await agentAccountOptions(agent);
		const label = (selection: string) =>
			labels.find((option) => option.selection === selection)?.label ??
			selection;
		adapter.accountReplaced(
			result.replaced.to,
			`The account ${label(result.replaced.from)} can no longer be used, so this chat continues on ${label(result.replaced.to)}.`,
		);
		return result.selection;
	};
	const create = (selection: string | null | undefined) => {
		const recovery = preparingRecovery;
		preparingRecovery = undefined;
		const relaunch = preparingRelaunch;
		preparingRelaunch = false;
		let checked: Promise<string | null | undefined> | undefined;
		return worker(
			selection,
			(value) => {
				account = value;
			},
			() => {
				checked ??= relaunch
					? relaunchOn({
							db,
							workspaceId: options.scopeId,
							agent,
							sessionId: nativeId,
							from: savedSelection,
							to: selection,
						})
					: recovery
						? recoverAccount({
								agent,
								sessionId: options.resume?.harnessSessionId,
								target: selection,
								sources: [savedSelection, recovery.sourceSelection],
								strictResume: options.strictResume,
							})
						: usable(selection);
				return checked;
			},
		);
	};
	const initial =
		relaunched || manualRecovery || savedSelection === undefined
			? options.accountSelection
			: savedSelection;
	const key = recoveryKey(options.scopeId, terminalId);
	const controller: {
		agent: SessionAccount["agent"];
		status: RecoveryStatus;
		changed(): void;
	} = {
		agent,
		status: { phase: "idle" } as RecoveryStatus,
		changed: () => adapter.changed(),
	};
	const adapter = new ForkQuotaRecoveryAdapter(
		{
			agent,
			create,
			onInitialReady(nativeSessionId) {
				if (relaunched && initial === undefined) {
					const routed = { hasSelection: false, accountSelection: null };
					writeRecovery(db, options.scopeId, terminalId, routed);
					writeRecovery(
						db,
						options.scopeId,
						profileKey(nativeSessionId),
						routed,
					);
				} else if (
					initial !== undefined &&
					(relaunched || (manualRecovery && initial !== null))
				) {
					writeRecovery(db, options.scopeId, terminalId, {
						hasSelection: true,
						nativeSessionId,
						accountSelection: initial,
					});
					remember(initial, nativeSessionId);
				} else if (
					account?.agent === agent &&
					account.credentialKind === "subscription"
				)
					remember(account.selection, nativeSessionId);
				else if (typeof initial === "string")
					remember(initial, nativeSessionId);
			},
			settings: () =>
				readRecovery(db, options.scopeId, terminalId) ?? {
					switchAccounts: false,
					resumeAtReset: false,
				},
			account: () => account,
			validate: async () =>
				!!account &&
				account.agent === agent &&
				(await validateSessionAccount(account)),
			quota: (others) => forkRecoveryQuota(agent, account, undefined, others),
			move: async (sessionId, selection) => {
				if (!account || !(await validateSessionAccount(account)))
					throw new Error("source_account_unverified");
				if (selection !== null) await assertIsolatedAccount(agent, selection);
				const dirs = await agentAccountOptions(agent);
				if (!dirs.some((d) => d.selection === selection))
					throw new Error("account_selection_unavailable");
				if (agent === "codex") {
					if (!account.directory || !selection)
						throw new Error("account_selection_unavailable");
					await moveCodexSession({
						sessionId,
						sourceDir: account.directory,
						targetDir: selection,
					});
					return;
				}
				const systemDir = join(homedir(), ".claude");
				const result = await moveClaudeSession({
					sessionId,
					configDirs: dirs.map((d) => d.selection ?? systemDir),
					targetDir: selection ?? systemDir,
				});
				if (!result.moved && result.reason === "session_not_found")
					throw new Error("session_not_found");
			},
			selected(selection, nativeSessionId) {
				writeRecovery(db, options.scopeId, terminalId, {
					hasSelection: true,
					nativeSessionId,
					accountSelection: selection,
				});
				remember(selection, nativeSessionId);
			},
			status: (status) => {
				controller.status = status;
			},
			onDispose: () => {
				if (recoveryControllers.get(key) === controller)
					recoveryControllers.delete(key);
			},
		},
		initial,
	);
	recoveryControllers.set(key, controller);
	return adapter;
}
