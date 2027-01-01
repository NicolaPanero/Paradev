import { expect, mock, test } from "bun:test";
import { invokeCommand } from "../../lib/fork/test-helpers";
import { withLocalHostService } from "../../lib/host/test-helpers";
import setDefault from "./default/command";
import list from "./list/command";
import rename from "./rename/command";

const row = {
	agent: "claude",
	credentialKind: "subscription",
	selection: "/claude/work",
	email: "work@example.test",
	sourceLabel: "~/.claude-work",
	plan: "max",
	status: "ok",
	isDefault: true,
	windows: [
		{
			id: "five_hour",
			label: "5h",
			usedPercent: 41.6,
			resetsAt: new Date("2027-01-04T12:00:00Z"),
		},
	],
};
const setDefaultAccount = mock(async (_input: unknown) => ({ success: true }));
const setAccountAlias = mock(async (_input: unknown) => ({ success: true }));
withLocalHostService("org-1", {
	"usage.quota": () => [
		row,
		{ ...row, selection: null, email: "cli@example.test" },
	],
	"agents.accountOptions": ({ agent }) =>
		agent === "claude"
			? [{ selection: "/claude/work", label: "Work", alias: "Work" }]
			: [],
	"usage.setDefaultAccount": setDefaultAccount,
	"usage.setAccountAlias": setAccountAlias,
});

test("the accounts show their name in the app and what is used, without the CLI login", async () => {
	const { data } = await invokeCommand(list);
	expect(data).toEqual([
		{
			agent: "claude",
			account: "Work",
			isDefault: true,
			plan: "max",
			paidByUse: false,
			state: "ok",
			limits: [
				{
					name: "5h",
					usedPercent: 42,
					startsAgainAt: "2027-01-04T12:00:00Z",
				},
			],
		},
	]);
});

test("an account is chosen and renamed by its name", async () => {
	const args = { agent: "claude", account: "work" };
	await invokeCommand(setDefault, {}, args);
	expect(setDefaultAccount).toHaveBeenLastCalledWith({
		agent: "claude",
		selection: "/claude/work",
		isolated: true,
	});
	await invokeCommand(rename, {}, { ...args, name: " Office " });
	expect(setAccountAlias).toHaveBeenLastCalledWith({
		agent: "claude",
		selection: "/claude/work",
		label: "Office",
	});
	await expect(
		invokeCommand(setDefault, {}, { ...args, account: "home" }),
	).rejects.toThrow('no account "home"');
});
