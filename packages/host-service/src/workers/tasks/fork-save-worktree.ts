import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createUserSimpleGit } from "../../runtime/git/simple-git";
import { defineWorkerTask } from "../define-worker-task";

const FALLBACK_IDENTITY = {
	GIT_AUTHOR_NAME: "Paradev",
	GIT_AUTHOR_EMAIL: "paradev@localhost",
	GIT_COMMITTER_NAME: "Paradev",
	GIT_COMMITTER_EMAIL: "paradev@localhost",
};

/**
 * Commits the worktree as it is now, with untracked files, to a ref of its
 * repository. Null when there is nothing to save. The user's index, files and
 * branch do not change.
 */
export const forkSaveWorktreeTask = defineWorkerTask<
	{ worktreePath: string; refPrefix: string; gitEnv: Record<string, string> },
	{ ref: string } | null
>({
	type: "git/forkSaveWorktree",
	handler: async ({ worktreePath, refPrefix, gitEnv }) => {
		const scratch = await mkdtemp(join(tmpdir(), "paradev-save-worktree-"));
		try {
			const identity = await createUserSimpleGit(worktreePath, { env: gitEnv })
				.raw(["var", "GIT_COMMITTER_IDENT"])
				.then(() => ({}))
				.catch(() => FALLBACK_IDENTITY);
			const git = createUserSimpleGit(worktreePath, {
				env: {
					...gitEnv,
					...identity,
					GIT_INDEX_FILE: join(scratch, "index"),
				},
			});
			await git.raw(["read-tree", "HEAD"]);
			await git.raw(["add", "-A"]);
			const tree = (await git.raw(["write-tree"])).trim();
			if (tree === (await git.revparse(["HEAD^{tree}"])).trim()) return null;
			const commit = (
				await git.raw([
					"commit-tree",
					tree,
					"-p",
					"HEAD",
					"-m",
					"Uncommitted changes saved before the worktree was removed",
				])
			).trim();
			const ref = `${refPrefix}/${commit.slice(0, 12)}`;
			await git.raw(["update-ref", ref, commit]);
			return { ref };
		} finally {
			await rm(scratch, { recursive: true, force: true });
		}
	},
});
