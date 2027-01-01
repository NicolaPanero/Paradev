import { expect, mock, test } from "bun:test";
import { invokeCommand } from "../../lib/fork/test-helpers";
import { withLocalHostService } from "../../lib/host/test-helpers";
import autoCompact from "./auto-compact/command";
import status from "./status/command";

const setAutoCompact = mock(async (_input: unknown) => null);
let checksDaily = true;
withLocalHostService("org-1", {
	"forkConnections.list": () => ({
		connections: [
			{
				id: "jira-1",
				provider: "jira",
				label: "Work",
				enabled: true,
				isDefault: true,
				agentAccess: true,
			},
			{ id: "bb-1", provider: "bitbucket", label: "Old", enabled: false },
		],
	}),
	"forkAgentCli.status": () => ({
		enabled: checksDaily,
		agents: [
			{
				id: "claude",
				installed: "2.1.0",
				latest: "2.2.0",
				newer: true,
				command: "claude update",
			},
			{ id: "grok", installed: null, latest: "1.0.0", newer: false },
		],
	}),
	"forkMcp.list": () => ({ servers: [{ name: "docs", enabled: true }] }),
	"forkAttachments.retention": () => ({ days: 30 }),
	"settings.agentConfigs.list": () => [
		{ id: "a-claude", presetId: "claude", command: "claude", label: "Claude" },
	],
	"agents.setAutoCompact": setAutoCompact,
	"agents.autoCompact": () => ({ value: 150_000, unit: "tokens", min: 67_000 }),
});

test("the status says what is connected, open to agents and old", async () => {
	expect((await invokeCommand(status)).data).toEqual({
		connections: [
			{
				service: "jira",
				name: "Work",
				isDefault: true,
				agentsCanUseIt: true,
			},
		],
		agents: [
			{
				agent: "claude",
				installed: "2.1.0",
				latest: "2.2.0",
				canUpdate: true,
			},
		],
		dailyVersionCheck: true,
		mcpServers: [{ name: "docs", on: true }],
		attachmentsKeptForDays: 30,
	});
});

test("without the daily check, the status says how to see the versions", async () => {
	checksDaily = false;
	const note = async (options = {}) =>
		(await invokeCommand<{ note?: string }>(status, options)).data.note;
	expect(await note()).toContain("--check");
	expect(await note({ check: true })).toBeUndefined();
	checksDaily = true;
});

test("the point where an agent compacts is a number, or its default", async () => {
	const set = (at: string) =>
		invokeCommand(autoCompact, { at }, { agent: "claude" });
	expect((await set("150000")).message).toBe(
		"Claude compacts at 150000 tokens in the chat.",
	);
	expect(setAutoCompact).toHaveBeenLastCalledWith({
		agent: "a-claude",
		value: 150_000,
	});
	await set("default");
	expect(setAutoCompact).toHaveBeenLastCalledWith({
		agent: "a-claude",
		value: null,
	});
	await expect(set("half")).rejects.toThrow('"half" is not a number');
	setAutoCompact.mockRejectedValueOnce(new Error("invalid_auto_compact_value"));
	await expect(set("50000")).rejects.toMatchObject({
		message: "Claude cannot compact at 50000",
		suggestion: "Pass at least 67000",
	});
});
