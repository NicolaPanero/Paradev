import { expect, test } from "bun:test";
import {
	durationWords,
	readDuration,
	readScheduleWords,
	scheduleWords,
} from "./schedule-words";

const WEEKDAYS = [1, 2, 3, 4, 5];
const WEEK = [1, 2, 3, 4, 5, 6, 0];

test("days and several times are read as a person writes them", () => {
	expect(readScheduleWords("mon-fri at 14:00, 9:00")).toEqual({
		days: WEEKDAYS,
		times: ["09:00", "14:00"],
		repeat: null,
	});
	expect(readScheduleWords("Mondays, Wed and sat 8 and 18:30")).toEqual({
		days: [1, 3, 6],
		times: ["08:00", "18:30"],
		repeat: null,
	});
	expect(readScheduleWords("weekend at 10").days).toEqual([6, 0]);
	expect(readScheduleWords("fri-mon at 10").days).toEqual([1, 5, 6, 0]);
	expect(readScheduleWords("every day at 07:15").days).toEqual(WEEK);
});

test("an interval can have a window, and without days it is for every day", () => {
	expect(readScheduleWords("sat,sun every 30 minutes from 9 to 18:00")).toEqual(
		{
			days: [6, 0],
			times: [],
			repeat: { every: 30, unit: "minutes", from: "09:00", to: "18:00" },
		},
	);
	expect(readScheduleWords("every 2 hours")).toEqual({
		days: WEEK,
		times: [],
		repeat: { every: 2, unit: "hours", from: "00:00", to: "23:59" },
	});
});

test("words that say no schedule are refused with the wrong part", () => {
	for (const [text, part] of [
		["mon-fri", "say the days"],
		["someday at 09:00", '"someday" is not a day'],
		["mo-fr at 09:00", '"mo" is not a day'],
		["mon at 25:00", '"25:00" is not a time'],
		["mon every 1h from 9 to 99", '"99" is not a time'],
		["mon at 9:0", '"9:0" is not a time'],
	] as const)
		expect(() => readScheduleWords(text)).toThrow(part);
});

test("the words of a saved schedule read back as the same schedule", () => {
	for (const words of [
		"mon-fri at 09:00, 14:00",
		"sat,sun every 30m from 09:00 to 18:00",
		"daily every 2h",
		"mon,wed,fri at 08:00",
	]) {
		expect(scheduleWords(readScheduleWords(words))).toBe(words);
	}
});

test("a length of time is read in minutes, hours or days", () => {
	expect(["0", "45m", "2h", "1d", "90"].map(readDuration)).toEqual([
		0, 45, 120, 1440, 90,
	]);
	expect([0, 45, 120, 1440].map(durationWords)).toEqual([
		"0m",
		"45m",
		"2h",
		"1d",
	]);
	expect(() => readDuration("soon")).toThrow("not a length of time");
});
