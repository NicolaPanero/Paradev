import { afterEach, expect, test } from "bun:test";
import { forkBotFixture } from "../../test/helpers/fork-bot-fixture";
import { forkWithoutBotTurns } from "../fork-bots/fork-bot-store";
import { createClosedMidTurn } from "./closedMidTurn";
import { forkResumeReopened } from "./forkReopenedChat";
import { closedChatsOf } from "./resumeAfterUpdate";

let open: ReturnType<typeof forkBotFixture> | null = null;
afterEach(async () => {
	await open?.dispose();
	open = null;
});

/** A bot whose turn was cut off, and the chats that the app asks about. */
async function cutOff() {
	open = forkBotFixture();
	const { chat, look, prompted, queue } = open;
	queue("Close the ticket");
	await look();
	await prompted(1);
	const closed = createClosedMidTurn({
		runtime: () => chat,
		resolveCwd: () => "/tmp",
		forkResumeReopened: (one) => forkResumeReopened(chat, one),
	});
	const chats = closedChatsOf(chat);
	expect(chats).toHaveLength(1);
	return { ...open, closed, chats };
}

test("Resume leaves a chat that a bot started again where it runs", async () => {
	const { agent, chat, chats, closed, end, events, look, prompted, restart } =
		await cutOff();
	for (const one of chats)
		closed.add({
			...one,
			prompts: [[{ type: "text", text: "And tell Marta" }]],
		});
	await restart();
	await look(3);
	await prompted(1, agent());
	const { sessionId } = agent();
	expect(await closed.resume()).toBe(1);
	expect(chat.live.get(sessionId)?.turn?.status).toBe("running");
	await end("Closed.");
	expect(events()[0]?.state).toBe("done");
	expect(await prompted(2)).toBe("And tell Marta");
	expect(agent().sessionId).toBe(sessionId);
});

test("the app does not ask about a chat that its bot starts again", async () => {
	const { chats, db, end } = await cutOff();
	expect(forkWithoutBotTurns(db, chats)).toEqual([]);
	const written = chats.map((one) => ({
		...one,
		pausedPrompts: [[{ type: "text" as const, text: "And tell Marta" }]],
	}));
	expect(forkWithoutBotTurns(db, written)).toEqual(written);
	await end("Closed.");
	expect(forkWithoutBotTurns(db, chats)).toEqual(chats);
});
