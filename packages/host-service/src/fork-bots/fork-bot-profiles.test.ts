import { afterEach, expect, test } from "bun:test";
import {
	existsSync,
	mkdtempSync,
	readdirSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { forkBotFixture } from "../../test/helpers/fork-bot-fixture";
import { forkBotWork } from "../db/fork-schema";
import { forkStopBot } from "./fork-bot-policy";
import { forkBotProfile, forkSweepBotProfiles } from "./fork-bot-profiles";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
	for (const clean of cleanup.splice(0)) await clean();
});

function botWithWork(...workspaceIds: string[]) {
	const f = forkBotFixture({ workspaceId: "home", generation: 1 });
	cleanup.push(f.dispose);
	for (const workspaceId of workspaceIds)
		f.db
			.insert(forkBotWork)
			.values({
				id: workspaceId,
				botId: "bot",
				title: "Fix the date",
				projectId: "p",
				workspaceId,
				state: "finished",
				askedAt: 1,
				createdAt: 1,
				updatedAt: 1,
			})
			.run();
	return f;
}

test("only the homes that a chat can open again stay", async () => {
	const f = botWithWork("work", "gone");
	f.workspace("work", { projectId: "p" });
	const bot = f.bot();
	const homes = {
		chat: forkBotProfile(bot, "home", "claude"),
		worker: forkBotProfile(bot, "work", "codex"),
		otherHost: forkBotProfile({ ...bot, scope: "other" }, "home", "claude"),
		beforeStop: forkBotProfile({ ...bot, generation: 0 }, "home", "claude"),
		deletedWorkspace: forkBotProfile(bot, "gone", "claude"),
		deletedBot: forkBotProfile({ ...bot, id: "old" }, "home", "claude"),
	};
	const user = mkdtempSync(join(tmpdir(), "bot-user-"));
	cleanup.push(() => rmSync(user, { recursive: true, force: true }));
	writeFileSync(join(user, "file"), "");
	symlinkSync(user, join(homes.beforeStop, "link"));
	await forkSweepBotProfiles(f.db, bot.scope);
	expect(
		Object.entries(homes).flatMap(([name, home]) =>
			existsSync(home) ? [name] : [],
		),
	).toEqual(["chat", "worker", "otherHost"]);
	expect(readdirSync(dirname(homes.chat))).toHaveLength(2);
	expect(readdirSync(user)).toEqual(["file"]);
});

test("a stop deletes the history of the agent", async () => {
	const f = botWithWork();
	const home = forkBotProfile(f.bot(), "home", "claude");
	await forkStopBot(f.ctx, f.bot());
	expect(existsSync(home)).toBe(false);
});
