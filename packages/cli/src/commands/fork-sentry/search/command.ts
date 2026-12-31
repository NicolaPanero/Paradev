import { number, string } from "@superset/cli-framework";
import { FORK_SENTRY_DEFAULT_SEARCH } from "@superset/shared/fork-integrations";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { errorLine, sentryOptions } from "../shared";

export default command({
	description: "Find Sentry errors",
	options: {
		query: string().desc(
			`Search in Sentry's syntax (default: ${FORK_SENTRY_DEFAULT_SEARCH.query})`,
		),
		project: string()
			.variadic()
			.desc("Sentry project, by its slug (default: all). Repeatable"),
		environment: string()
			.variadic()
			.desc("Sentry environment (default: all). Repeatable"),
		limit: number().int().min(1).max(100).default(20).desc("How many errors"),
		...sentryOptions,
	},
	run: async ({ ctx, options }) => {
		const client = await resolveHostClient(ctx, {});
		const errors = await client.forkTasks.agentErrors.query({
			account: options.account ?? undefined,
			search: {
				projects: options.project ?? [],
				environments: options.environment ?? [],
				query: options.query ?? FORK_SENTRY_DEFAULT_SEARCH.query,
				filters: null,
			},
			limit: options.limit,
		});
		return {
			data: errors,
			message: errors.map(errorLine).join("\n") || "No errors.",
		};
	},
});
