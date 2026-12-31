import { expect, test } from "bun:test";
import {
	type ForkScheduleEntry,
	type ForkScheduleRepeat,
	forkLastScheduledTime,
	forkNextScheduledTimes,
	forkRunsPerDay,
	forkSameSchedule,
	forkScheduleConfig,
	forkScheduleGap,
	forkScheduleOf,
	forkScheduleTimes,
} from "./fork-schedule";

const timeZone = "Europe/Rome";
const WEEK = [1, 2, 3, 4, 5];
const FRIDAY = 5;
const at = (iso: string) => Date.parse(iso);

const fixed = (days: number[], ...times: string[]): ForkScheduleEntry => ({
	days,
	times,
	repeat: null,
});
const repeated = (
	days: number[],
	repeat: Partial<ForkScheduleRepeat> = {},
): ForkScheduleEntry => ({
	days,
	times: [],
	repeat: {
		every: 30,
		unit: "minutes",
		from: "09:00",
		to: "18:00",
		...repeat,
	},
});
const last = (iso: string, ...entries: ForkScheduleEntry[]) => {
	const found = forkLastScheduledTime({ entries, timeZone }, at(iso));
	return found && `${found.date} ${found.time}`;
};
const next = (iso: string, count: number, ...entries: ForkScheduleEntry[]) =>
	forkNextScheduledTimes({ entries, timeZone }, at(iso), count).map(
		({ date, time }) => `${date} ${time}`,
	);

test("a repeated run counts from the start and stops at the end", () => {
	const times = (repeat: Partial<ForkScheduleRepeat>) =>
		forkScheduleTimes([repeated(WEEK, repeat)], FRIDAY);
	expect(times({ every: 4, unit: "hours" })).toEqual([
		"09:00",
		"13:00",
		"17:00",
	]);
	expect(times({ every: 45, from: "08:10", to: "10:00" })).toEqual([
		"08:10",
		"08:55",
		"09:40",
	]);
	expect(
		times({ every: 1, unit: "hours", from: "00:00", to: "23:59" }),
	).toHaveLength(24);
	expect(forkScheduleTimes([repeated(WEEK)], 6)).toEqual([]);
});

test("the times of several entries come together, once each", () => {
	const entries = [
		fixed([FRIDAY], "14:00", "09:00"),
		repeated([FRIDAY, 6], { every: 2, unit: "hours", to: "13:00" }),
	];
	expect(forkScheduleTimes(entries, FRIDAY)).toEqual([
		"09:00",
		"11:00",
		"13:00",
		"14:00",
	]);
	expect(forkRunsPerDay(entries)).toBe(4);
});

test("the last time can be on an earlier day", () => {
	const entries = [fixed(WEEK, "09:00", "23:30")];
	expect(last("2026-10-30T07:59:00Z", ...entries)).toBe("2026-10-29 23:30");
	expect(last("2026-10-30T08:00:00Z", ...entries)).toBe("2026-10-30 09:00");
	expect(last("2026-11-02T07:00:00Z", ...entries)).toBe("2026-10-30 23:30");
	expect(last("2026-10-30T08:00:00Z")).toBeNull();
});

test("the next times go on to the following days", () => {
	expect(
		next(
			"2026-10-30T16:40:00Z",
			4,
			repeated([FRIDAY], { every: 10, from: "17:00", to: "18:00" }),
			fixed([0], "10:00"),
		),
	).toEqual([
		"2026-10-30 17:50",
		"2026-10-30 18:00",
		"2026-11-01 10:00",
		"2026-11-06 17:00",
	]);
});

test("a time that the spring change removes does not run", () => {
	const night = repeated([0], { from: "01:30", to: "03:30" });
	expect(next("2026-03-28T23:00:00Z", 3, night)).toEqual([
		"2026-03-29 01:30",
		"2026-03-29 03:00",
		"2026-03-29 03:30",
	]);
});

test("a time that the autumn change repeats runs once", () => {
	const night = fixed([0], "02:30");
	const [first] = forkNextScheduledTimes(
		{ entries: [night], timeZone },
		at("2026-10-24T22:00:00Z"),
		1,
	);
	expect(first?.instant).toBe(at("2026-10-25T00:30:00Z"));
	expect(next("2026-10-25T00:30:00Z", 1, night)).toEqual(["2026-11-01 02:30"]);
	expect(last("2026-10-25T01:45:00Z", night)).toBe("2026-10-25 02:30");
});

test("a schedule with a missing or impossible part cannot be saved", () => {
	expect(forkScheduleGap([])).toBe("days");
	expect(forkScheduleGap([fixed(WEEK, "09:00"), fixed([], "10:00")])).toBe(
		"days",
	);
	expect(forkScheduleGap([fixed(WEEK)])).toBe("times");
	expect(forkScheduleGap([fixed(WEEK, "09:00", "")])).toBe("times");
	expect(forkScheduleGap([repeated(WEEK, { every: 4 })])).toBe("interval");
	expect(forkScheduleGap([repeated(WEEK, { every: 1.5 })])).toBe("interval");
	expect(forkScheduleGap([repeated(WEEK, { every: 24, unit: "hours" })])).toBe(
		"interval",
	);
	expect(forkScheduleGap([repeated(WEEK, { to: "09:00" })])).toBe("window");
	expect(
		forkScheduleGap([
			fixed(WEEK, "09:00", "14:00"),
			repeated([6], { every: 1, unit: "hours" }),
		]),
	).toBeNull();
});

test("an automation with a single time is read as one entry, and keeps its times", () => {
	const old = { days: [1, 5], time: "07:15", timeZone };
	const schedule = forkScheduleOf(old);
	expect(schedule).toEqual({ entries: [fixed([1, 5], "07:15")], timeZone });
	expect(forkScheduleConfig(schedule)).toMatchObject(old);
	expect(
		forkSameSchedule(schedule, {
			entries: [fixed([5], "07:15"), fixed([1], "07:15")],
			timeZone,
		}),
	).toBe(true);
	expect(forkSameSchedule(schedule, { ...schedule, timeZone: "UTC" })).toBe(
		false,
	);
});

test("an older host gets the first time of the first entry", () => {
	expect(
		forkScheduleConfig({
			entries: [repeated([6], { from: "10:00" }), fixed(WEEK, "08:00")],
			timeZone,
		}),
	).toMatchObject({ days: [6], time: "10:00" });
});

test("a time that the user emptied before choosing an interval is not saved", () => {
	const entry = { ...repeated([1]), times: ["", "10:00"] };
	const { entries } = forkScheduleConfig({ entries: [entry], timeZone });
	expect(forkScheduleGap([entry])).toBeNull();
	expect(entries).toEqual([{ ...entry, times: ["10:00"] }]);
});
