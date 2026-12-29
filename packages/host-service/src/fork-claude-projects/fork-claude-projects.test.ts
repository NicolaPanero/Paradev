import { afterEach, beforeEach, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	rmSync,
	symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	removeBrokenProjectLinks,
	startForkClaudeProjectRepair,
} from "./fork-claude-projects";

let projects: string;
beforeEach(() => {
	projects = mkdtempSync(join(tmpdir(), "fork-claude-projects-"));
});
afterEach(() => rmSync(projects, { recursive: true, force: true }));

test("only a link to a missing project folder is removed", () => {
	mkdirSync(join(projects, "-old-a"));
	symlinkSync("-old-a", join(projects, "-new-a"));
	symlinkSync("-old-b", join(projects, "-new-b"));
	symlinkSync("/Volumes/not-mounted/chats", join(projects, "-external"));

	expect(removeBrokenProjectLinks(projects)).toBe(1);
	expect(readdirSync(projects).sort()).toEqual([
		"-external",
		"-new-a",
		"-old-a",
	]);
});

test("a folder that disappears later loses its link while the host runs", async () => {
	mkdirSync(join(projects, "-old"));
	symlinkSync("-old", join(projects, "-new"));
	const stop = startForkClaudeProjectRepair([projects], 1);
	try {
		rmSync(join(projects, "-old"), { recursive: true });
		while (readdirSync(projects).length) await Bun.sleep(1);
	} finally {
		stop();
	}
	expect(readdirSync(projects)).toEqual([]);
});
