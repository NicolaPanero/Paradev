import { expect, test } from "bun:test";
import { askingBot, freeBot, pausedBot } from "../../fixtures";
import { forkBotAlerts } from "./forkBotAlerts";

const kinds = (result: ReturnType<typeof forkBotAlerts>) =>
	result.fresh.map(({ bot, kind }) => `${bot.name}: ${kind}`);

test("the first look only records, then each new need is told once", () => {
	const first = forkBotAlerts(null, [askingBot, freeBot]);
	expect(first.fresh).toEqual([]);
	const second = forkBotAlerts(first.seen, [
		{
			...askingBot,
			failed: 2,
			questions: [
				...askingBot.questions,
				{ id: "question-2", question: "Now?", options: [], createdAt: 2 },
			],
		},
		pausedBot,
	]);
	expect(kinds(second)).toEqual([
		"Grace: question",
		"Grace: failed",
		"Linus: paused",
	]);
	expect(second.fresh[0]?.text).toBe("Now?");
	expect(
		forkBotAlerts(second.seen, [{ ...askingBot, failed: 2 }, pausedBot]).fresh,
	).toEqual([]);
});

test("a need that went away and comes back is told again", () => {
	const paused = forkBotAlerts(new Set(), [pausedBot]);
	const resumed = forkBotAlerts(paused.seen, [
		{ ...pausedBot, paused: false, pausedReason: null },
	]);
	expect(kinds(forkBotAlerts(resumed.seen, [pausedBot]))).toEqual([
		"Linus: paused",
	]);
});
