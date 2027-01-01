import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import {
	formatDate,
	formatDateTime,
	formatNumber,
} from "@superset/i18n/format";
import {
	type ForkSchedule,
	type ForkScheduleEntry,
	forkNextScheduledTimes,
	forkScheduleTimes,
} from "@superset/shared/fork-integrations";

/** The days of the week in the order of the form. 0 is Sunday. */
export const FORK_WEEK = [
	{ day: 1, label: msg({ message: "Mon" }) },
	{ day: 2, label: msg({ message: "Tue" }) },
	{ day: 3, label: msg({ message: "Wed" }) },
	{ day: 4, label: msg({ message: "Thu" }) },
	{ day: 5, label: msg({ message: "Fri" }) },
	{ day: 6, label: msg({ message: "Sat" }) },
	{ day: 0, label: msg({ message: "Sun" }) },
];

/** A clock time such as 14:30, as the user's language writes it. */
function clockText(time: string): string {
	return formatDate(new Date(`2026-01-01T${time}:00Z`), {
		hour: "numeric",
		minute: "2-digit",
		timeZone: "UTC",
	});
}

function daysText(days: number[], i18n: I18n): string {
	const chosen = FORK_WEEK.map(({ day }) => days.includes(day));
	if (chosen.every(Boolean)) return i18n._(msg({ message: "Every day" }));
	const label = (index: number) => {
		const day = FORK_WEEK[index];
		return day ? i18n._(day.label) : "";
	};
	const parts: string[] = [];
	for (let start = 0; start < chosen.length; start++) {
		if (!chosen[start]) continue;
		let end = start;
		while (chosen[end + 1]) end++;
		if (end - start > 1) {
			parts.push(`${label(start)}–${label(end)}`);
			start = end;
		} else parts.push(label(start));
	}
	return parts.join(", ");
}

/** One part of a schedule in a line, such as "Mon–Fri · 9:00 AM, 2:00 PM". */
export function forkScheduleText(entry: ForkScheduleEntry, i18n: I18n): string {
	const { days, repeat } = entry;
	const parts = [daysText(days, i18n)];
	if (repeat) {
		const amount = formatNumber(repeat.every, {
			style: "unit",
			unit: repeat.unit === "hours" ? "hour" : "minute",
			unitDisplay: "short",
		});
		parts.push(i18n._(msg({ message: `every ${amount}` })));
		if (repeat.from !== "00:00" || repeat.to !== "23:59")
			parts.push(`${clockText(repeat.from)}–${clockText(repeat.to)}`);
	} else
		parts.push(
			forkScheduleTimes([entry], days[0] ?? 0)
				.map(clockText)
				.join(", "),
		);
	return parts.join(" · ");
}

/** The next runs of a schedule, with their day, in its time zone. */
export function forkNextRunTexts(
	schedule: ForkSchedule,
	now: number,
	count: number,
): string[] {
	return forkNextScheduledTimes(schedule, now, count).map(({ instant }) =>
		formatDateTime(instant, {
			weekday: "short",
			day: "numeric",
			month: "short",
			hour: "numeric",
			minute: "2-digit",
			timeZone: schedule.timeZone,
		}),
	);
}
