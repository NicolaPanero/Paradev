import { positional } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { errorLine, sentryOptions } from "../shared";

export default command({
	description: "Read a Sentry error with the stack trace of its latest event",
	args: [
		positional("error")
			.required()
			.desc("Error, by its ID, its short ID such as APP-1A, or its link"),
	],
	options: sentryOptions,
	run: async ({ ctx, args, options }) => {
		const client = await resolveHostClient(ctx, {});
		const error = await client.forkTasks.agentError.query({
			account: options.account ?? undefined,
			error: args.error as string,
		});
		return {
			data: error,
			message: `${errorLine(error)}\n${error.url}\n\n${error.report}`,
		};
	},
});
