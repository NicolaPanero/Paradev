import { CLIError, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption, runArg } from "../shared";

const REPORTS = ["analyze", "implement", "review"] as const;

export default command({
	description: "Read what an agent wrote in a step of a flow",
	args: [runArg],
	options: {
		step: string()
			.enum(...REPORTS)
			.desc("Step of the flow (default: the last one with a text)"),
		...localOption,
	},
	run: async ({ ctx, args, options }) => {
		const client = await resolveHostClient(ctx, {});
		const run = (await client.forkTasks.flowRuns.query()).find(
			(item) => item.id === args.run,
		);
		if (!run)
			throw new CLIError(
				"There is no flow with this run ID",
				"For a single run, find its chat with `paradev sessions list --local --workspace WORKSPACE_ID`, then read it with `paradev sessions read`",
			);
		const kind =
			options.step ??
			[...REPORTS].reverse().find((step) => run.texts.includes(step));
		const text =
			kind && (await client.forkTasks.flowText.query({ runId: run.id, kind }));
		return {
			data: { run: run.id, step: kind ?? null, text: text ?? null },
			message: text || "The agent did not write anything yet.",
		};
	},
});
