import {
	FORK_PROVIDER_DEFINITIONS,
	forkDraftOfRule,
	forkNextScheduledTimes,
	forkOpenToAgents,
} from "@superset/shared/fork-integrations";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { automationArg, findAutomation, localOption } from "../shared";

const MEANING = {
	start: "starts a run",
	handled: "already handled",
	baseline: "was there before the automation, so it does not start",
	limit: "has reached the limit of runs",
	missed: "is too late",
};

export default command({
	description: "Show what an automation would react to now. Nothing starts",
	args: [automationArg],
	options: localOption,
	run: async ({ ctx, args }) => {
		const client = await resolveHostClient(ctx, {});
		const rule = await findAutomation(client, args.automation as string);
		const { kind, schedule, connectionId } = forkDraftOfRule(rule);
		if (kind === "schedule") {
			const times = forkNextScheduledTimes(schedule, Date.now(), 10).map(
				({ date, time }) => `${date} ${time}`,
			);
			return {
				data: { timezone: schedule.timeZone, nextRuns: times },
				message: times.join("\n"),
			};
		}
		const [events, { connections }] = await Promise.all([
			client.forkTasks.automationPreview.query({ id: rule.id }),
			client.forkConnections.list.query(),
		]);
		const account = connections.find((item) => item.id === connectionId);
		// The account is closed to agents, so they only learn how many match.
		const closed =
			account && !forkOpenToAgents(account)
				? FORK_PROVIDER_DEFINITIONS[account.provider].name
				: null;
		const matches = events.map((event) => ({
			...(closed ? {} : { title: event.title, url: event.url }),
			result: MEANING[event.status],
		}));
		return {
			data: {
				matches,
				...(closed
					? {
							note: `Titles are hidden: the user can turn on "Let agents use ${closed}" in Settings > Fork Settings > Connections.`,
						}
					: {}),
			},
			message:
				matches
					.map((match) =>
						[match.title, match.result].filter(Boolean).join("  "),
					)
					.join("\n") || "Nothing matches now.",
		};
	},
});
