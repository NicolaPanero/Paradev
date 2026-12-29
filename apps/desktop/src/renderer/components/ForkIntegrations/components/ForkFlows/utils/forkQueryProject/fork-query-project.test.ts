import { expect, test } from "bun:test";
import { forkJiraQuery } from "../../../ForkJiraTasks/fork-jira-query";
import { forkQueryProject } from "./forkQueryProject";

test("the workflow follows the selected Jira project even with board and assignee filters", () => {
	const query = forkJiraQuery({
		scope: "mine",
		status: "new",
		search: "",
		project: "APP",
		boardFilter: "314",
		jql: "",
	});
	expect(forkQueryProject(query)).toBe("APP");
});

test("ambiguous JQL leaves the workflow choice to each issue", () => {
	expect(forkQueryProject("project = APP OR project = OTHER")).toBe("");
	expect(forkQueryProject('text ~ "project = OTHER"')).toBe("");
});
