import { expect, test } from "bun:test";
import { forkAgentCliDue } from "./forkAgentCliDue";

const claude = {
	id: "claude",
	label: "Claude Code",
	installed: "2.1.352",
	latest: "2.1.352",
	command: "claude update",
	newer: false,
	snoozed: true,
	newest: {
		version: "2.1.354",
		command: "claude install latest",
		snoozed: false,
	},
};

test("a stable install is told about a newer latest version", () => {
	expect(forkAgentCliDue([claude])).toMatchObject([
		{ latest: "2.1.354", command: "claude install latest", target: "newest" },
	]);
});

test("the followed channel comes first, and Later hides each version on its own", () => {
	const [row] = forkAgentCliDue([
		{ ...claude, installed: "2.1.345", newer: true, snoozed: false },
	]);
	expect(row).toMatchObject({ latest: "2.1.352", command: "claude update" });
	expect(row?.target).toBeUndefined();
	expect(
		forkAgentCliDue([
			{ ...claude, newest: { ...claude.newest, snoozed: true } },
		]),
	).toEqual([]);
});
