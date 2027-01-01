import { CLIError } from "@superset/cli-framework";
import type { ForkScheduleEntry } from "@superset/shared/fork-integrations";

export const SCHEDULE_EXAMPLES =
	'"mon-fri at 09:00, 14:00", "sat,sun every 30m from 09:00 to 18:00", "daily every 2h"';

const DAYS = [
	"sunday",
	"monday",
	"tuesday",
	"wednesday",
	"thursday",
	"friday",
	"saturday",
];
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const GROUPS: Record<string, number[]> = {
	"": WEEK,
	daily: WEEK,
	"every day": WEEK,
	weekdays: [1, 2, 3, 4, 5],
	weekends: [6, 0],
};
const ALL_DAY = { from: "00:00", to: "23:59" };
const WHEN =
	/^(?<days>.*?)\s*(?:\bevery\s+(?<every>\d+)\s*(?<unit>m|h)[a-z]*(?:\s+from\s+(?<from>\S+)\s+to\s+(?<to>\S+))?|(?:\bat\s+)?(?<times>\d[\d:,\s]*(?:and\s+\d[\d:]*)?))$/;

function refuse(text: string, why: string): never {
	throw new CLIError(`"${text}" is not a schedule: ${why}`, SCHEDULE_EXAMPLES);
}

function clock(text: string, whole: string): string {
	const [, hours = "", minutes = "00"] =
		text.trim().match(/^(\d{1,2})(?::(\d{2}))?$/) ?? [];
	if (!hours || Number(hours) > 23 || Number(minutes) > 59)
		return refuse(whole, `"${text.trim()}" is not a time from 00:00 to 23:59`);
	return `${hours.padStart(2, "0")}:${minutes}`;
}

function dayIndex(text: string, whole: string): number {
	const name = text.replace(/days$/, "day");
	const index = DAYS.findIndex(
		(day) => name.length >= 3 && day.startsWith(name),
	);
	return index < 0 ? refuse(whole, `"${text}" is not a day`) : index;
}

function daysOf(text: string, whole: string): number[] {
	const group = GROUPS[text] ?? GROUPS[`${text}s`];
	if (group) return group;
	const chosen = text
		.split(/\s*(?:,|\band\b)\s*/)
		.filter(Boolean)
		.flatMap((part) => {
			const [first = "", last] = part.split(/\s*-\s*/);
			const from = dayIndex(first, whole);
			if (last === undefined) return [from];
			const length = ((dayIndex(last, whole) - from + 7) % 7) + 1;
			return Array.from({ length }, (_, step) => (from + step) % 7);
		});
	return WEEK.filter((day) => chosen.includes(day));
}

/** Reads one part of a schedule, such as "mon-fri at 09:00, 14:00". */
export function readScheduleWords(text: string): ForkScheduleEntry {
	const words = text.trim().toLowerCase().replace(/\s+/g, " ");
	const found = words.match(WHEN)?.groups;
	if (!found)
		return refuse(text, "say the days, then the times or the interval");
	const days = daysOf(found.days ?? "", text);
	if (found.every)
		return {
			days,
			times: [],
			repeat: {
				every: Number(found.every),
				unit: found.unit === "h" ? "hours" : "minutes",
				...(found.from && found.to
					? { from: clock(found.from, text), to: clock(found.to, text) }
					: ALL_DAY),
			},
		};
	const times = (found.times ?? "").split(/\s*(?:,|\band\b)\s*/);
	return {
		days,
		times: [...new Set(times.map((time) => clock(time, text)))].sort(),
		repeat: null,
	};
}

function dayWords(days: number[]): string {
	const chosen = WEEK.filter((day) => days.includes(day));
	if (chosen.length === 7) return "daily";
	const names = chosen.map((day) => DAYS[day]?.slice(0, 3));
	const first = WEEK.indexOf(chosen[0] ?? 0);
	const isRange =
		chosen.length > 2 &&
		chosen.every((day, index) => WEEK[first + index] === day);
	return isRange ? `${names[0]}-${names.at(-1)}` : names.join(",");
}

/** The words that `readScheduleWords` reads. */
export function scheduleWords({
	days,
	times,
	repeat,
}: ForkScheduleEntry): string {
	if (!repeat) return `${dayWords(days)} at ${times.join(", ")}`;
	const { every, unit, from, to } = repeat;
	const isAllDay = from === ALL_DAY.from && to === ALL_DAY.to;
	return [
		dayWords(days),
		`every ${every}${unit === "hours" ? "h" : "m"}`,
		...(isAllDay ? [] : [`from ${from} to ${to}`]),
	].join(" ");
}

/** Minutes from "0", "45m", "2h" or "1d". */
export function readDuration(text: string): number {
	const [, amount, unit = "m"] =
		text
			.trim()
			.toLowerCase()
			.match(/^(\d+)\s*(m|h|d)?$/) ?? [];
	if (!amount)
		throw new CLIError(
			`"${text}" is not a length of time`,
			"Write 0, 45m, 2h or 1d",
		);
	return Number(amount) * { m: 1, h: 60, d: 24 * 60 }[unit as "m" | "h" | "d"];
}

export function durationWords(minutes: number): string {
	if (minutes && minutes % (24 * 60) === 0) return `${minutes / (24 * 60)}d`;
	return minutes && minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
}
