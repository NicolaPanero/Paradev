import { expect, test } from "bun:test";
import { forkActiveAccount } from "./fork-active-account";

test("only the current chat and provider can supply the account, including a CLI login", () => {
	const account = {
		agent: "codex",
		selection: null,
		credentialKind: "subscription",
		identity: "id",
		email: "user@example.com",
	} as const;
	const binding = { chatSessionId: "child", account };
	expect(forkActiveAccount("codex", "child", binding)).toBe(account);
	expect(forkActiveAccount("claude", "child", binding)).toBeUndefined();
	expect(forkActiveAccount("codex", "parent", binding)).toBeUndefined();
	expect(forkActiveAccount("codex", null, binding)).toBeUndefined();
});
