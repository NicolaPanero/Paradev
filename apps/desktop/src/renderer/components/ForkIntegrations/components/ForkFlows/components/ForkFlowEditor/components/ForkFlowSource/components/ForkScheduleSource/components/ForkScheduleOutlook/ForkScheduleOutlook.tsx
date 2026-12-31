import { Trans } from "@lingui/react/macro";
import { formatNumber } from "@superset/i18n/format";
import {
	type ForkSchedule,
	forkRunsPerDay,
	forkScheduleGap,
} from "@superset/shared/fork-integrations";
import { useForkBots } from "../../../../../../../../../../hooks/useForkBots";
import { forkNextRunTexts } from "../../../../../../../../utils/forkScheduleText";

const SHOWN_RUNS = 3;
/** More new workspaces a day than a user expects. */
const MANY_WORKSPACES = 4;

/** What the schedule on the screen would do. */
export function ForkScheduleOutlook({
	schedule,
	botId,
}: {
	schedule: ForkSchedule;
	/** The bot it wakes, or null for a new agent each time. */
	botId: string | null;
}) {
	const { data: bots } = useForkBots();
	if (forkScheduleGap(schedule.entries)) return null;
	const bot = bots?.find(({ id }) => id === botId);
	const perDay = forkRunsPerDay(schedule.entries);
	const count = formatNumber(perDay);
	const next = forkNextRunTexts(schedule, Date.now(), SHOWN_RUNS).join(" · ");
	const name = bot?.name;
	const limit = formatNumber(bot?.maxWakes ?? 0);
	return (
		<div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
			<p>
				<Trans>Next runs: {next}</Trans>
			</p>
			{perDay > 1 && (
				<p>
					<Trans>Runs on a full day: {count}</Trans>
				</p>
			)}
			{bot && perDay > bot.maxWakes && (
				<p className="text-warning">
					<Trans>
						{name} wakes up at most {limit} times a day, so it misses some of
						them. You can raise this limit on its page.
					</Trans>
				</p>
			)}
			{botId === null && perDay > MANY_WORKSPACES && (
				<p className="text-warning">
					<Trans>
						Each run makes a new workspace. For work this frequent, a bot is
						better: it always uses the same one.
					</Trans>
				</p>
			)}
		</div>
	);
}
