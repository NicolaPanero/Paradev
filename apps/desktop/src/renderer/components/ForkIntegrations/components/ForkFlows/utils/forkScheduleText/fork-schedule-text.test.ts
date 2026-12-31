import { expect, test } from "bun:test";
import { i18n } from "@superset/i18n";
import type { ForkScheduleEntry } from "@superset/shared/fork-integrations";
import { forkScheduleText } from "./forkScheduleText";

const text = (entry: Partial<ForkScheduleEntry>) =>
	forkScheduleText(
		{ days: [1, 2, 3, 4, 5], times: [], repeat: null, ...entry },
		i18n,
	).replace(/\u202f/g, " ");

test("days that follow each other become a range, and the times are in order", () => {
	expect(text({ times: ["14:00", "09:00"] })).toBe(
		"Mon–Fri · 9:00 AM, 2:00 PM",
	);
	expect(text({ days: [0, 6, 1, 2, 3], times: ["07:30"] })).toBe(
		"Mon–Wed, Sat, Sun · 7:30 AM",
	);
});

test("a repeated run says how often and between which times", () => {
	const repeat = {
		every: 30,
		unit: "minutes",
		from: "09:00",
		to: "18:00",
	} as const;
	expect(text({ repeat })).toBe("Mon–Fri · every 30 min · 9:00 AM–6:00 PM");
	expect(
		text({
			days: [0, 1, 2, 3, 4, 5, 6],
			repeat: { every: 2, unit: "hours", from: "00:00", to: "23:59" },
		}),
	).toBe("Every day · every 2 hr");
});
