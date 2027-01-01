import { Trans, useLingui } from "@lingui/react/macro";
import type { ForkSchedule } from "@superset/shared/fork-integrations";
import {
	forkNextRunTexts,
	forkScheduleText,
} from "../../utils/forkScheduleText";

/** When an automation runs, and the next time if it is on. */
export function ForkScheduleSummary({
	schedule,
	isOn,
}: {
	schedule: ForkSchedule;
	isOn: boolean;
}) {
	const { i18n } = useLingui();
	const parts = schedule.entries.map((entry) => forkScheduleText(entry, i18n));
	const [next] = isOn ? forkNextRunTexts(schedule, Date.now(), 1) : [];
	return (
		<div className="space-y-0.5 text-xs text-muted-foreground">
			{[...new Set(parts)].map((text) => (
				<p key={text} className="text-foreground">
					{text}
				</p>
			))}
			{next && (
				<p>
					<Trans>Next run: {next}</Trans>
				</p>
			)}
		</div>
	);
}
