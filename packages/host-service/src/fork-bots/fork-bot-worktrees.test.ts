import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forkBotFixture } from "../../test/helpers/fork-bot-fixture";
import { forkBots } from "../db/fork-schema";
import { projects } from "../db/schema";
import {
	resolveTeardownCommand,
	runTeardown,
} from "../runtime/teardown/teardown";
import {
	resolveInitialCommand,
	startSetupTerminalIfPresent,
} from "../trpc/router/workspace-creation/shared/setup-terminal";
import { forkMarkBotWorktree } from "./fork-bot-worktrees";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
	for (const clean of cleanup.splice(0)) await clean();
});

test("no script of a project runs after a protected agent could change it, also without its bot", async () => {
	const work = mkdtempSync(join(tmpdir(), "bot-worktree-"));
	const f = forkBotFixture();
	cleanup.push(f.dispose, () => rmSync(work, { recursive: true, force: true }));
	mkdirSync(join(work, ".superset"));
	writeFileSync(
		join(work, ".superset", "config.json"),
		JSON.stringify({ setup: ["touch set-up"], teardown: ["touch torn-down"] }),
	);
	f.db.update(projects).set({ repoPath: work }).run();
	f.workspace("work", { worktreePath: work });
	const scripts = { repoPath: work, projectId: "p", worktreePath: work };
	expect(resolveInitialCommand(scripts)).not.toBeNull();
	expect(resolveTeardownCommand(scripts)).not.toBeNull();
	forkMarkBotWorktree(f.db, "work");
	f.db.delete(forkBots).run();
	expect(
		await startSetupTerminalIfPresent({ ctx: f.ctx, workspaceId: "work" }),
	).toEqual({ terminal: null, warning: null, chained: false });
	expect(
		await runTeardown({
			db: f.db,
			workspaceId: "work",
			timeoutMs: 1,
			...scripts,
		}),
	).toEqual({ status: "skipped" });
});
