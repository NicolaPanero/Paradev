import { spawn } from "node:child_process";
import type { ForkFlowChanges } from "@superset/shared/fork-integrations";
import type { SimpleGit } from "simple-git";
import { forkDetectBranchBase } from "../trpc/router/git/utils/fork-branch-base";
import { resolveBaseComparison } from "../trpc/router/git/utils/git-helpers";

const MAX_FILES = 200;
const CHECK_TIMEOUT_MS = 30 * 60_000;
const OUTPUT_LIMIT = 8000;

export async function forkGitHead(git: SimpleGit): Promise<string> {
	return (await git.revparse(["HEAD"])).trim();
}

/** Paths of the files that differ from the last commit. */
export async function forkGitDirty(git: SimpleGit): Promise<string[]> {
	const entries = (await git.raw(["status", "--porcelain", "-z"])).split("\0");
	const files: string[] = [];
	for (let i = 0; i < entries.length; i++) {
		const entry = entries[i];
		if (!entry) continue;
		files.push(entry.slice(3));
		if (/^[RC]|^.[RC]/.test(entry)) i++;
	}
	return files;
}

export async function forkGitChanges(
	git: SimpleGit,
	base: string,
): Promise<ForkFlowChanges> {
	const files = (
		await git.raw(["diff", "--numstat", "--no-renames", "-z", base, "HEAD"])
	)
		.split("\0")
		.filter(Boolean)
		.map((entry) => {
			const [added, removed, ...path] = entry.split("\t");
			return {
				path: path.join("\t"),
				added: Number(added) || 0,
				removed: Number(removed) || 0,
			};
		});
	return {
		base,
		head: await forkGitHead(git),
		files: files.slice(0, MAX_FILES),
		more: Math.max(0, files.length - MAX_FILES),
	};
}

/** The commit where the current branch left its base branch. */
export async function forkGitBranchPoint(
	git: SimpleGit,
): Promise<string | null> {
	const { baseBranch } = await forkDetectBranchBase(git);
	const base = await resolveBaseComparison(git, baseBranch ?? undefined);
	if (!base) return null;
	return (
		(
			await git.raw(["merge-base", "HEAD", base.baseRef]).catch(() => "")
		).trim() || null
	);
}

/** The branch of the remote that the current branch started from. */
export async function forkGitTargetBranch(
	git: SimpleGit,
): Promise<string | null> {
	const { baseBranch } = await forkDetectBranchBase(git);
	const name = baseBranch?.replace(/^refs\/(heads|remotes)\//, "");
	if (!name || name === "HEAD") return null;
	const remotes = await git.getRemotes();
	const remote = remotes.find((item) => name.startsWith(`${item.name}/`));
	return remote ? name.slice(remote.name.length + 1) : name;
}

/** Runs a check command. Stops it with all it started when `signal` aborts. */
export function forkRunFlowCheck(
	cwd: string,
	command: string,
	signal: AbortSignal,
	timeoutMs = CHECK_TIMEOUT_MS,
): Promise<{ ok: boolean; output: string }> {
	return new Promise((resolve) => {
		const child = spawn("/bin/sh", ["-lc", command], {
			cwd,
			detached: true,
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		let note = "";
		const read = (chunk: Buffer) => {
			output = `${output}${chunk}`.slice(-OUTPUT_LIMIT);
		};
		child.stdout.on("data", read);
		child.stderr.on("data", read);
		const kill = () => {
			try {
				if (child.pid) process.kill(-child.pid, "SIGKILL");
			} catch {}
		};
		const timer = setTimeout(() => {
			note = `\nThe check did not end in ${Math.round(timeoutMs / 60_000)} minutes.`;
			kill();
		}, timeoutMs);
		signal.addEventListener("abort", kill, { once: true });
		const end = (ok: boolean, extra = "") => {
			clearTimeout(timer);
			signal.removeEventListener("abort", kill);
			resolve({ ok, output: `${output}${note}${extra}` });
		};
		child.once("error", (error) => end(false, error.message));
		child.once("close", (code) => end(code === 0));
		if (signal.aborted) kill();
	});
}
