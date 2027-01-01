import { afterEach, beforeEach, expect, test } from "bun:test";
import {
	CODEX_CHAT,
	chatTransferFixture,
	WORKSPACE,
} from "../../../../test/helpers/fork-chat-transfer-fixture";

let computer: ReturnType<typeof chatTransferFixture>;
beforeEach(() => {
	computer = chatTransferFixture();
});
afterEach(() => computer.close());

test("a chat on the disk goes on in its workspace, with the account that has it", async () => {
	const opened = await computer.caller.agentOpenChat({
		workspaceId: WORKSPACE,
		chatId: CODEX_CHAT,
		prompt: "Go on",
	});
	expect(opened).toMatchObject({
		state: "resumed",
		workspaceId: WORKSPACE,
		agent: "Codex",
		shownInApp: true,
	});
	expect(computer.launches).toMatchObject([
		{
			harness: "codex-acp",
			scopeId: WORKSPACE,
			cwd: computer.repo,
			agentConfigId: "codex-config",
			accountSelection: null,
			resume: { harnessSessionId: CODEX_CHAT },
		},
	]);
});

test("an unknown chat starts nothing", async () => {
	await expect(
		computer.caller.agentOpenChat({ workspaceId: WORKSPACE, chatId: "other" }),
	).rejects.toThrow("no chat with this ID");
	expect(computer.launches).toHaveLength(0);
});
