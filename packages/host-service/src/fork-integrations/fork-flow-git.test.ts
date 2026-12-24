import { afterEach, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	createGitFixture,
	type GitFixture,
} from "../../test/helpers/git-fixture";
import {
	forkGitBranchPoint,
	forkGitChanges,
	forkGitDirty,
	forkGitHead,
	forkGitTargetBranch,
	forkRunFlowCheck,
} from "./fork-flow-git";

let repo: GitFixture;
afterEach(() => repo?.dispose());

test("reads what a branch changed and where it started", async () => {
	repo = await createGitFixture();
	const { commit, git, repoPath } = repo;
	const base = await forkGitHead(git);
	await git.raw(["branch", "develop"]);
	await git.raw(["checkout", "-q", "-b", "fix/date", "develop"]);
	await commit("fix", { "a b.txt": "one\ntwo\n" });
	expect(await forkGitChanges(git, base)).toEqual({
		base,
		head: await forkGitHead(git),
		files: [{ path: "a b.txt", added: 2, removed: 0 }],
		more: 0,
	});
	expect(await forkGitTargetBranch(git)).toBe("develop");
	expect(await forkGitBranchPoint(git)).toBe(base);

	expect(await forkGitDirty(git)).toEqual([]);
	writeFileSync(join(repoPath, "new.txt"), "x");
	await git.raw(["mv", "a b.txt", "c.txt"]);
	rmSync(join(repoPath, "README.md"));
	expect((await forkGitDirty(git)).sort()).toEqual([
		"README.md",
		"c.txt",
		"new.txt",
	]);
});

test("a check ends with its output, and stops when its flow does", async () => {
	repo = await createGitFixture();
	const run = (command: string, signal: AbortSignal, timeout?: number) =>
		forkRunFlowCheck(repo.repoPath, command, signal, timeout);
	const { signal } = new AbortController();
	expect(await run("echo out; echo err >&2; exit 3", signal)).toEqual({
		ok: false,
		output: expect.stringMatching(/out[\s\S]*err|err[\s\S]*out/),
	});
	expect((await run("true", signal)).ok).toBe(true);
	expect((await run("sleep 30", signal, 20)).output).toContain("did not end");
	const stopped = new AbortController();
	const check = run("sleep 30 & sleep 30", stopped.signal);
	stopped.abort();
	expect((await check).ok).toBe(false);
});
