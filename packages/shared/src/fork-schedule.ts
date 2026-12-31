import {
	forkAddDays,
	forkLocalDateTime,
	forkResolveLocalTime,
	forkWeekday,
} from "./fork-local-time";

export const FORK_SCHEDULE_LIMITS = {
	entries: 10,
	times: 24,
	/** Shortest time between two repeated runs. */
	minMinutes: 5,
} as const;

/** The longest that a missed run can be late, in days. */
const LOOK_BACK_DAYS = 7;
const LOOK_AHEAD_DAYS = 15;
const DEFAULT_TIME = "09:00";

/** Runs again and again between two times of the day, both included. */
export interface ForkScheduleRepeat {
	every: number;
	unit: "minutes" | "hours";
	from: string;
	to: string;
}

/** The runs on some days of the week. 0 is Sunday. */
export interface ForkScheduleEntry {
	days: number[];
	/** Clock times, as HH:MM. `repeat` replaces them. */
	times: string[];
	repeat: ForkScheduleRepeat | null;
}

export interface ForkSchedule {
	entries: ForkScheduleEntry[];
	timeZone: string;
}

/** `days` and `time` are for a host that knows a single time. */
export interface ForkScheduleConfig {
	days: number[];
	time: string;
	timeZone: string;
	entries?: ForkScheduleEntry[];
}

export interface ForkScheduledTime {
	date: string;
	time: string;
	instant: number;
}

const minutesOf = (time: string) => {
	const [hours = 0, minutes = 0] = time.split(":").map(Number);
	return hours * 60 + minutes;
};

const clock = (minutes: number) =>
	`${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const stepOf = ({ every, unit }: ForkScheduleRepeat) =>
	unit === "hours" ? every * 60 : every;

/** The times of a day when these entries start, in order. */
function sortedTimes(entries: ForkScheduleEntry[]): string[] {
	const times = entries.flatMap(({ times, repeat }) => {
		if (!repeat) return times;
		const step = stepOf(repeat);
		const first = minutesOf(repeat.from);
		const count = Math.floor((minutesOf(repeat.to) - first) / step) + 1;
		return step > 0 && count > 0
			? Array.from({ length: count }, (_, index) => clock(first + index * step))
			: [];
	});
	return [...new Set(times)].sort();
}

export function forkScheduleTimes(
	entries: ForkScheduleEntry[],
	weekday: number,
): string[] {
	return sortedTimes(entries.filter(({ days }) => days.includes(weekday)));
}

/** How often it runs on its busiest day. */
export function forkRunsPerDay(entries: ForkScheduleEntry[]): number {
	return Math.max(
		...[0, 1, 2, 3, 4, 5, 6].map(
			(weekday) => forkScheduleTimes(entries, weekday).length,
		),
	);
}

export type ForkScheduleGap = "days" | "times" | "interval" | "window";

/** The first thing that is missing or wrong in a schedule. */
export function forkScheduleGap(
	entries: ForkScheduleEntry[],
): ForkScheduleGap | null {
	if (entries.length === 0) return "days";
	for (const { days, times, repeat } of entries) {
		if (days.length === 0) return "days";
		if (!repeat) {
			if (times.length === 0 || times.some((time) => !time)) return "times";
			continue;
		}
		if (
			!Number.isInteger(repeat.every) ||
			stepOf(repeat) < FORK_SCHEDULE_LIMITS.minMinutes ||
			stepOf(repeat) >= 24 * 60
		)
			return "interval";
		if (!repeat.from || !repeat.to || repeat.to <= repeat.from) return "window";
	}
	return null;
}

/** The schedule that an automation saved. */
export function forkScheduleOf(config: Record<string, unknown>): ForkSchedule {
	const { days, time, timeZone, entries } =
		config as Partial<ForkScheduleConfig>;
	return {
		entries:
			Array.isArray(entries) && entries.length > 0
				? entries
				: [
						{
							days: Array.isArray(days)
								? days.filter((day) => Number.isInteger(day))
								: [1, 2, 3, 4, 5],
							times: [
								typeof time === "string" && /^\d{2}:\d{2}$/.test(time)
									? time
									: DEFAULT_TIME,
							],
							repeat: null,
						},
					],
		timeZone:
			typeof timeZone === "string" && timeZone
				? timeZone
				: Intl.DateTimeFormat().resolvedOptions().timeZone,
	};
}

export function forkScheduleConfig({
	entries,
	timeZone,
}: ForkSchedule): ForkScheduleConfig {
	const [first] = entries;
	return {
		days: first?.days ?? [],
		time: (first && sortedTimes([first])[0]) ?? DEFAULT_TIME,
		timeZone,
		// A time that the user emptied before choosing an interval is not one.
		entries: entries.map((entry) => ({
			...entry,
			times: entry.times.filter(Boolean),
		})),
	};
}

/** Whether two schedules start at the same times. */
export function forkSameSchedule(a: ForkSchedule, b: ForkSchedule): boolean {
	const key = ({ entries, timeZone }: ForkSchedule) =>
		JSON.stringify([
			timeZone,
			...[0, 1, 2, 3, 4, 5, 6].map((weekday) =>
				forkScheduleTimes(entries, weekday),
			),
		]);
	return key(a) === key(b);
}

/** The last time that has already come, at most a week ago. */
export function forkLastScheduledTime(
	{ entries, timeZone }: ForkSchedule,
	now: number,
): ForkScheduledTime | null {
	const today = forkLocalDateTime(now, timeZone);
	for (let back = 0; back <= LOOK_BACK_DAYS; back++) {
		const date = forkAddDays(today.date, -back);
		for (const time of forkScheduleTimes(
			entries,
			forkWeekday(date),
		).reverse()) {
			if (back === 0 && time > today.time) continue;
			const slot = forkResolveLocalTime({ date, time, timeZone });
			if (slot.kind !== "missing" && slot.instant <= now)
				return { date, time, instant: slot.instant };
		}
	}
	return null;
}

/** The next times, in order. A clock change can remove one. */
export function forkNextScheduledTimes(
	{ entries, timeZone }: ForkSchedule,
	now: number,
	count: number,
): ForkScheduledTime[] {
	const next: ForkScheduledTime[] = [];
	const today = forkLocalDateTime(now, timeZone);
	for (let ahead = 0; ahead <= LOOK_AHEAD_DAYS; ahead++) {
		const date = forkAddDays(today.date, ahead);
		for (const time of forkScheduleTimes(entries, forkWeekday(date))) {
			if (ahead === 0 && time < today.time) continue;
			const slot = forkResolveLocalTime({ date, time, timeZone });
			if (slot.kind === "missing" || slot.instant <= now) continue;
			next.push({ date, time, instant: slot.instant });
			if (next.length === count) return next;
		}
	}
	return next;
}
