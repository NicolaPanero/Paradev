import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { presetForAnyHarness } from "@superset/chat/core";
import type { HarnessFactoryOptions } from "@superset/chat-runtime";
import type { HostDb } from "../db";
import { forkAssertBotAccount } from "../fork-bots/fork-bot-sandbox";
import { getDefaultAccountSelections } from "../trpc/router/usage/default-account";
import {
	assertIsolatedAccount,
	isolatedAccountQuota,
} from "../trpc/router/usage/fork-isolated-accounts";
import { getQuota } from "../trpc/router/usage/fork-quota-cache";
import type { UsageAccount } from "../trpc/router/usage/types";
import type { HostServiceContext } from "../types";
import type { ChatTarget } from "./chatLaunchTarget";
import { forkMoveWorkspaceChat } from "./forkMoveChatSession";

type Agent = "claude" | "codex";

const LOCAL = "local:";
const localSelection = (key: string | undefined) =>
	key?.startsWith(LOCAL) ? key.slice(LOCAL.length) || null : undefined;

/** A chat restarted from the usage limit notice names its new account by key. */
export function withForkRelaunchAccount(
	options: HarnessFactoryOptions,
): HarnessFactoryOptions {
	const selection = localSelection(options.relaunchAccountKey);
	return selection === undefined
		? options
		: { ...options, accountSelection: selection };
}

/** Brings the conversation to the login the chat starts on. Undefined: the router's. */
export async function forkMoveToRelaunchAccount(
	{
		db,
		workspaceId,
		agent,
		sessionId,
		from,
		to,
	}: {
		db: HostDb;
		workspaceId: string;
		agent: Agent;
		sessionId: string | undefined;
		from: string | null | undefined;
		to: string | null | undefined;
	},
	deps = { validate: assertIsolatedAccount, move: forkMoveWorkspaceChat },
): Promise<string | null | undefined> {
	if (to) await deps.validate(agent, to);
	if (!sessionId) return to;
	const defaults = getDefaultAccountSelections(db);
	await deps.move(db, workspaceId, {
		agent,
		sessionId,
		current: [from],
		target:
			to !== undefined
				? to
				: agent === "codex"
					? defaults.codexHome
					: defaults.claudeConfigDir,
	});
	return to;
}

function canonical(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		return resolve(path);
	}
}

/** The login a pinned chat runs on, whatever the default is. */
export function forkPinnedTarget(
	agent: Agent,
	env: NodeJS.ProcessEnv,
): Promise<ChatTarget> | undefined {
	const key = agent === "codex" ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR";
	if (env.SUPERSET_PINNED_ACCOUNT_ENV !== key) return undefined;
	const profile = env[key] || null;
	const systemHome =
		agent === "codex" &&
		(env.SUPERSET_AMBIENT_CODEX_HOME || join(homedir(), ".codex"));
	const selection =
		profile && systemHome && canonical(profile) === canonical(systemHome)
			? null
			: profile;
	return Promise.resolve({ kind: "local", selection });
}

/** The system login cannot stay the default while an account with its own profile works. */
export function forkSwitchableLogins(accounts: UsageAccount[]): UsageAccount[] {
	const own = new Set(
		accounts
			.filter(
				(account) =>
					account.selection !== null &&
					account.credentialKind === "subscription" &&
					account.status !== "signed_out",
			)
			.map((account) => account.agent),
	);
	return accounts.filter(
		(account) => account.selection !== null || !own.has(account.agent),
	);
}

/** The logins a limited chat can move to, refused here if a protected bot cannot use them. */
export async function forkChatLogins(
	ctx: HostServiceContext,
	{ sessionId, key }: { sessionId: string; key?: string },
	accounts: () => Promise<UsageAccount[]> = async () =>
		isolatedAccountQuota(await getQuota(false)),
): Promise<UsageAccount[]> {
	const live = ctx.runtime.chat?.()?.live.get(sessionId);
	const agent = live && presetForAnyHarness(live.state.harness);
	const selection = localSelection(key);
	if (
		live &&
		selection !== undefined &&
		(agent === "claude" || agent === "codex")
	)
		await forkAssertBotAccount(ctx.db, live.scopeId, agent, selection);
	return forkSwitchableLogins(await accounts());
}
