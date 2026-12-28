import { expect, test } from "bun:test";
import {
	forkAgentFieldValue,
	forkCopiedValue,
	forkIssueRef,
} from "./fork-jira-agent";

const choices = [
	{ id: "10", value: "Cart" },
	{ id: "11", name: "Pay, refund" },
];

test("an issue is named by its key or by a link, which also says the site", () => {
	const site = "acme.atlassian.net";
	expect(forkIssueRef(" app-12 ")).toEqual({ key: "APP-12", site: null });
	expect(forkIssueRef(`https://${site}/browse/APP-12?focusedId=1`)).toEqual({
		key: "APP-12",
		site,
	});
	expect(
		forkIssueRef(
			`https://${site}/jira/software/projects/APP/boards/1?selectedIssue=APP-7`,
		),
	).toEqual({ key: "APP-7", site });
	expect(() => forkIssueRef('APP-1" OR project = HR')).toThrow(
		"not a Jira issue key",
	);
});

test("a choice is sent with its ID, alone or in a list", () => {
	const field = { id: "f", name: "Module", required: true };
	const one = { ...field, schema: { type: "option" }, allowedValues: choices };
	const many = {
		...field,
		schema: { type: "array", items: "option" },
		allowedValues: choices,
	};
	expect(forkAgentFieldValue(one, "cart")).toEqual({ id: "10" });
	expect(forkAgentFieldValue(many, "Cart, 11")).toEqual([
		{ id: "10" },
		{ id: "11" },
	]);
	expect(forkAgentFieldValue(many, "Pay, refund")).toEqual([{ id: "11" }]);
	expect(() => forkAgentFieldValue(one, "Menu")).toThrow(
		'"Menu" is not a value of Module (Cart, Pay, refund)',
	);
});

test("text, numbers, labels and people keep the form that Jira takes", () => {
	const field = (type: string, items?: string) => ({
		id: "f",
		name: "F",
		required: true,
		schema: { type, items },
	});
	expect(forkAgentFieldValue(field("string"), " a, b ")).toBe(" a, b ");
	expect(forkAgentFieldValue(field("number"), "3.5")).toBe(3.5);
	expect(forkAgentFieldValue(field("array", "string"), "a, b")).toEqual([
		"a",
		"b",
	]);
	expect(forkAgentFieldValue(field("user"), "42")).toEqual({ accountId: "42" });
});

test("a value copied from the parent keeps only what identifies it", () => {
	const doc = { type: "doc", content: [] };
	expect(
		forkCopiedValue([{ id: "10", value: "Cart", self: "https://jira/10" }]),
	).toEqual([{ id: "10" }]);
	expect(forkCopiedValue({ accountId: "me", displayName: "Me" })).toEqual({
		accountId: "me",
	});
	expect(
		forkCopiedValue({ id: "1", value: "A", child: { id: "2", value: "B" } }),
	).toEqual({ id: "1", child: { id: "2" } });
	expect(forkCopiedValue(doc)).toBe(doc);
	expect(forkCopiedValue(null)).toBeUndefined();
});
