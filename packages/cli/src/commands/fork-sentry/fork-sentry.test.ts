import { expect, mock, test } from "bun:test";
import { FORK_SENTRY_DEFAULT_SEARCH } from "@superset/shared/fork-integrations";
import { invokeCommand } from "../../lib/fork/test-helpers";
import { withLocalHostService } from "../../lib/host/test-helpers";
import issue from "./issue/command";
import search from "./search/command";

const ERROR = {
	id: "42",
	shortId: "APP-1A",
	level: "error",
	title: "TypeError: x is undefined",
	count: 12,
	url: "https://acme.sentry.io/issues/42/",
};
const agentErrors = mock(async (_input: unknown) => [ERROR]);
withLocalHostService("org-1", {
	"forkTasks.agentErrors": agentErrors,
	"forkTasks.agentError": () => ({ ...ERROR, report: "at cart.ts:12" }),
});

test("a search without words finds the errors that need care", async () => {
	expect((await invokeCommand(search, { limit: 20 })).message).toBe(
		"APP-1A  error  TypeError: x is undefined  (12 events)",
	);
	expect(agentErrors).toHaveBeenLastCalledWith({
		search: {
			projects: [],
			environments: [],
			query: FORK_SENTRY_DEFAULT_SEARCH.query,
			filters: null,
		},
		limit: 20,
	});
});

test("an error comes with its stack trace", async () => {
	expect(
		(await invokeCommand(issue, {}, { error: "APP-1A" })).message,
	).toContain("at cart.ts:12");
});
