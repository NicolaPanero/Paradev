import { CLIError, positional, string } from "@superset/cli-framework";
import { FORK_FLOW_ACTIONS } from "@superset/shared/fork-integrations";
import { command } from "../../../lib/command";
import { singleRunView } from "../../../lib/fork/flow-view";
import { readText } from "../../../lib/fork/read-text";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption, runArg } from "../shared";

const SINGLE = ["retry", "cancel", "verified", "release"] as const;

export default command({
	description:
		"Tell a run what the user decided, with one of the actions that `fork-flows runs` lists",
	args: [
		runArg,
		positional("action")
			.required()
			.desc(
				"approve, approve_all, changes, retry, continue, skip, complete or discard for a flow; retry, cancel, verified or release for a single run",
			),
	],
	options: {
		note: string().desc("What the agent must know or change"),
		noteFile: string().desc("File with the note, or - for stdin"),
		ticketTitle: string().desc("Title of the ticket that waits for approval"),
		ticketDescription: string().desc("Description of that ticket"),
		...localOption,
	},
	run: async ({ ctx, args, options }) => {
		const client = await resolveHostClient(ctx, {});
		const { run: id, action } = args as { run: string; action: string };
		const refuse = (actions: string[]): never => {
			throw new CLIError(
				`This run cannot take "${action}" now`,
				actions.length
					? `Possible: ${actions.join(", ")}`
					: "It needs no decision",
			);
		};
		const done = { data: { run: id, action }, message: `Done: ${action}.` };
		const note = readText(options.note, options.noteFile);
		const { ticketTitle, ticketDescription } = options;
		const changesTicket = ticketTitle != null || ticketDescription != null;
		const approves = action === "approve" || action === "approve_all";
		const flow = (await client.forkTasks.flowRuns.query()).find(
			(run) => run.id === id,
		);
		if (flow) {
			if (action === "merge")
				throw new CLIError(
					"The user merges a pull request in the app",
					"Open the flow in the Flows page",
				);
			const known = FORK_FLOW_ACTIONS.find((item) => item === action);
			if (!known || !flow.actions.includes(known))
				return refuse(flow.actions.filter((item) => item !== "merge"));
			if (note !== undefined && !approves && action !== "changes")
				throw new CLIError(
					`Nobody reads a note with "${action}"`,
					"Pass it with approve, approve_all or changes",
				);
			if (changesTicket && !(approves && flow.draft))
				throw new CLIError(
					"No ticket waits for approval here",
					"Leave out --ticket-title and --ticket-description",
				);
			await client.forkTasks.flowAction.mutate({
				runId: id,
				action: known,
				note,
				ticket:
					flow.draft && changesTicket
						? {
								summary: ticketTitle ?? flow.draft.summary,
								description: ticketDescription ?? flow.draft.description,
							}
						: undefined,
			});
			return done;
		}
		const single = (await client.forkTasks.automationAttempts.query({})).find(
			(run) => run.id === id,
		);
		if (!single)
			throw new CLIError(
				"There is no run with this ID",
				"See: fork-flows runs",
			);
		const { actions } = singleRunView(single);
		const known = SINGLE.find((item) => item === action);
		if (!known || !actions.includes(known)) return refuse(actions);
		if (note !== undefined || changesTicket)
			throw new CLIError(
				"Only a flow takes a note or a ticket",
				"This is a single run: write in its chat",
			);
		await client.forkTasks.automationAttemptAction.mutate({
			attemptId: id,
			action: known,
		});
		return done;
	},
});
