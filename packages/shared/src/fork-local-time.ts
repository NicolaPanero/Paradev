const pad = (value: number) => String(value).padStart(2, "0");

const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10);

function offsetMinutes(instant: number, timeZone: string): number {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone,
		hourCycle: "h23",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	}).formatToParts(new Date(instant));
	const value = (type: string) =>
		Number(parts.find((part) => part.type === type)?.value);
	const wall = Date.UTC(
		value("year"),
		value("month") - 1,
		value("day"),
		value("hour"),
		value("minute"),
		value("second"),
	);
	return Math.round((wall - Math.floor(instant / 1000) * 1000) / 60_000);
}

export type ForkLocalTime =
	| { kind: "ok"; instant: number; offsetMinutes: number }
	| { kind: "ambiguous"; instant: number; offsetMinutes: number }
	| { kind: "missing" };

/** Resolves a wall-clock date and time in a time zone, across DST changes. */
export function forkResolveLocalTime({
	date,
	time,
	timeZone,
}: {
	date: string;
	time: string;
	timeZone: string;
}): ForkLocalTime {
	const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
	const [hour = 0, minute = 0] = time.split(":").map(Number);
	const wall = Date.UTC(year, month - 1, day, hour, minute);
	const offsets = new Set([
		offsetMinutes(wall - 86_400_000, timeZone),
		offsetMinutes(wall + 86_400_000, timeZone),
	]);
	const matches = [...offsets]
		.map((offset) => ({ offset, instant: wall - offset * 60_000 }))
		.filter(
			({ instant, offset }) => offsetMinutes(instant, timeZone) === offset,
		)
		.sort((a, b) => a.instant - b.instant);
	const first = matches[0];
	if (!first) return { kind: "missing" };
	return {
		kind: matches.length > 1 ? "ambiguous" : "ok",
		instant: first.instant,
		offsetMinutes: first.offset,
	};
}

/** Calendar day and clock time of an instant in a time zone. */
export function forkLocalDateTime(
	instant: number,
	timeZone: string,
): { date: string; time: string } {
	const local = new Date(instant + offsetMinutes(instant, timeZone) * 60_000);
	return {
		date: isoDate(local.getTime()),
		time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`,
	};
}

/** Calendar day of an instant in a time zone, as YYYY-MM-DD. */
export function forkLocalDate(instant: number, timeZone: string): string {
	return forkLocalDateTime(instant, timeZone).date;
}

/** The calendar day that comes `days` after another one. */
export function forkAddDays(date: string, days: number): string {
	return isoDate(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000);
}

/** The weekday of a calendar day. 0 is Sunday. */
export function forkWeekday(date: string): number {
	return new Date(`${date}T12:00:00Z`).getUTCDay();
}
