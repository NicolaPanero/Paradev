import { afterEach, beforeEach, expect, test } from "bun:test";
import {
	appendFileSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { forkAutomationFixture } from "../../test/helpers/fork-automation-fixture";
import { forkBots } from "../db/fork-schema";
import { workspaces } from "../db/schema";
import {
	forkKeepBotMemory,
	forkReadBotMemory,
	forkWriteBotFiles,
	forkWriteBotMemory,
} from "./fork-bot-home";

const project = { id: "p", name: "app", path: "/repo" };
let folder = "";
let base: ReturnType<typeof forkAutomationFixture>;
const text = (name: string) => readFileSync(join(folder, name), "utf8");
const bot = () => {
	const row = base.db.select().from(forkBots).get();
	if (!row) throw new Error("no bot");
	return row;
};

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "fork-bot-home-"));
	base = forkAutomationFixture();
	base.workspace("home", { projectId: null, worktreePath: folder });
	base.db
		.insert(forkBots)
		.values({
			id: "bot",
			scope: "org",
			name: "Ada",
			face: "ada",
			role: "Look after the bookings",
			agent: { agent: "claude" },
			projectIds: ["p"],
			maxWakes: 5,
			maxWork: 2,
			workspaceId: "home",
			createdAt: 1,
			updatedAt: 1,
		})
		.run();
});
afterEach(() => {
	base.sqlite.close();
	rmSync(folder, { recursive: true, force: true });
});

test("new settings replace the identity, and the text of the user stays", () => {
	forkWriteBotFiles(folder, bot(), [project]);
	expect(text("AGENTS.md")).toContain("Look after the bookings");
	expect(text("AGENTS.md")).toContain("app: `/repo` (project ID `p`)");
	expect(text("CLAUDE.md")).toBe("@AGENTS.md\n");
	appendFileSync(join(folder, "AGENTS.md"), "\nAlways say hello.\n");

	forkWriteBotFiles(folder, { ...bot(), role: "Watch the errors" }, []);
	expect(text("AGENTS.md")).toContain("Watch the errors");
	expect(text("AGENTS.md")).not.toContain("Look after the bookings");
	expect(text("AGENTS.md")).toContain("you cannot give work to other agents");
	expect(text("AGENTS.md")).toEndWith("\nAlways say hello.\n");
});

test("the user does not overwrite what the bot wrote in the meantime", () => {
	forkWriteBotFiles(folder, bot(), [project]);
	const read = forkReadBotMemory(base.ctx, bot());
	if (!read) throw new Error("no memory");
	writeFileSync(join(folder, "MEMORY.md"), "Marta decides");
	expect(forkWriteBotMemory(base.ctx, bot(), "Mine", read.revision)).toBeNull();
	const again = forkReadBotMemory(base.ctx, bot());
	expect(again?.text).toBe("Marta decides");
	expect(
		forkWriteBotMemory(base.ctx, bot(), "Mine", again?.revision ?? ""),
	).toMatchObject({ text: "Mine" });
	expect(text("MEMORY.md")).toBe("Mine");
});

test("a bot that loses its folder keeps its memory", () => {
	forkWriteBotFiles(folder, bot(), [project]);
	writeFileSync(join(folder, "MEMORY.md"), "Marta decides");
	forkKeepBotMemory(base.ctx, bot());
	rmSync(join(folder, "MEMORY.md"));
	forkWriteBotFiles(folder, bot(), [project]);
	expect(text("MEMORY.md")).toBe("Marta decides");
	base.db
		.update(workspaces)
		.set({ archivedAt: 1, archiveReason: "deleted" })
		.where(eq(workspaces.id, "home"))
		.run();
	expect(forkReadBotMemory(base.ctx, bot())).toBeNull();
});

test("memory never follows a link to another file", () => {
	const target = join(folder, "private");
	writeFileSync(target, "private");
	symlinkSync(target, join(folder, "MEMORY.md"));
	expect(() => forkReadBotMemory(base.ctx, bot())).toThrow();
	expect(text("private")).toBe("private");
});
