import { expect, test } from "bun:test";
import { forkFolderTags, forkFolderText } from "./forkFolderTags";

const names = new Map([["automation", "Triage"]]);

test("a renamed folder shows its name and keeps its tag", () => {
	expect(forkFolderText(["automation", "errors"], names)).toBe(
		"Triage, errors",
	);
	expect(forkFolderTags("triage, Errors", names)).toEqual([
		"automation",
		"errors",
	]);
});

test("an empty name means no folder", () => {
	expect(forkFolderTags(" , ", names)).toEqual([]);
});
