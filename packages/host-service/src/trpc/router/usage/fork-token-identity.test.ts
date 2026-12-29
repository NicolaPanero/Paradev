import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hasUnreadRecoveryAccount } from "../../../chat-v3/forkQuotaRecoveryPolicy";
import { ForkAccountRegistry } from "./fork-account-registry";
import {
	isolatedAccountOptions,
	projectIsolatedQuota,
} from "./fork-isolated-accounts";
import {
	createLocalClaudeProfile,
	replaceLocalClaudeToken,
} from "./local-claude-token";
import { readAccountIdentity } from "./session-account/session-account";
import type { UsageAccount } from "./types";

let home = "";
afterEach(() => rmSync(home, { recursive: true, force: true }));

async function tokenAccount() {
	home = mkdtempSync(join(tmpdir(), "token-account-"));
	const input = {
		token: `sk-ant-oat01-${"a".repeat(64)}`,
		label: "Work",
		makeDefault: false,
	};
	const selection = await createLocalClaudeProfile(input, async () => {}, home);
	const registry = new ForkAccountRegistry(join(home, "registry"));
	const options = () =>
		isolatedAccountOptions("claude", {
			registry,
			discovered: async () => [{ selection, credentialKind: "subscription" }],
			identity: readAccountIdentity,
			independent: async () => true,
		});
	const usage: UsageAccount = {
		agent: "claude",
		selection,
		credentialKind: "subscription",
		accountKey: "token",
		sourceLabel: selection,
		email: null,
		plan: null,
		status: "unavailable",
		statusDetail: null,
		windows: [],
		creditsBalance: null,
		extraUsage: null,
		isDefault: false,
		localSetupToken: true,
		fetchedAt: new Date(),
	};
	return { input, selection, registry, options, usage };
}

test("an account added with a token is listed by its name, also after a new token", async () => {
	const { input, selection, registry, options, usage } = await tokenAccount();
	expect(await options()).toMatchObject([
		{ selection, label: "Work", reconnect: false },
	]);
	await replaceLocalClaudeToken(
		{ token: `${input.token}b`, label: "Personal" },
		selection,
		home,
	);
	const claude = await options();
	expect(claude).toMatchObject([{ label: "Personal", reconnect: false }]);
	expect(
		projectIsolatedQuota([usage], registry.list(), { claude, codex: [] }),
	).toMatchObject([{ selection, email: "Personal", status: "unavailable" }]);
});

test("a chat at its limit does not wait for the quota of a token, which never shows", async () => {
	const { usage } = await tokenAccount();
	const current = "/current";
	expect(hasUnreadRecoveryAccount([usage], current, undefined, new Map())).toBe(
		false,
	);
	expect(
		hasUnreadRecoveryAccount(
			[{ ...usage, localSetupToken: undefined }],
			current,
			undefined,
			new Map(),
		),
	).toBe(true);
});
