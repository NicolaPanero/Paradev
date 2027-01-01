import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { sentryOptions } from "../shared";

export default command({
	description: "List the Sentry projects and their environments",
	options: sentryOptions,
	run: async ({ ctx, options }) => {
		const client = await resolveHostClient(ctx, {});
		const projects = await client.forkTasks.agentErrorProjects.query({
			account: options.account ?? undefined,
		});
		return {
			data: projects,
			message:
				projects
					.map(({ slug, environments }) =>
						[slug, environments.join(", ")].filter(Boolean).join("  "),
					)
					.join("\n") || "No projects.",
		};
	},
});
