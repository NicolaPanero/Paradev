import { expect, test } from "bun:test";
import { forkObserveMerge } from "./fork-jira-merge";

test("only a previously open linked PR can trigger a merge transition once", () => {
	const pr = { url: "https://example.test/team/app/pull/42", state: "merged" };
	expect(forkObserveMerge(null, pr).merged).toBe(false);
	const open = forkObserveMerge(null, { ...pr, state: "open" });
	expect(forkObserveMerge(open.next, { ...pr, url: "another" }).merged).toBe(
		false,
	);
	const merged = forkObserveMerge(open.next, pr);
	expect(merged.merged).toBe(true);
	expect(forkObserveMerge(merged.next, pr).merged).toBe(false);
});
