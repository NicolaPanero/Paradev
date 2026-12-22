import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { forkToolPath } from "./fork-tool-path";
import { TRANSFER_AGENTS } from "./registry";

/** txcript's harness ids, as Superset's agent presets know them. */
const AGENT_BY_HARNESS = {
	claude_code: "claude",
	codex: "codex",
	cursor: "cursor-agent",
	grok: "grok",
	opencode: "opencode",
} as const;

export type ExternalAgent =
	(typeof AGENT_BY_HARNESS)[keyof typeof AGENT_BY_HARNESS];

export interface ExternalSession {
	agent: ExternalAgent;
	sessionId: string;
	title: string | null;
	/** The first prompt, for chats without a title. */
	preview: string | null;
	timestamp: string;
	updatedAt: string | null;
	cwd: string | null;
	gitBranch: string | null;
	model: string | null;
	/** The login holding it, for Claude and Codex; null is the system default. */
	accountSelection: string | null;
	storeRoot?: string;
}

const listedSchema = z.array(
	z.object({
		harness: z.string(),
		id: z.string().min(1),
		timestamp: z.string(),
		title: z.string().nullable().optional(),
		preview: z.string().nullable().optional(),
		updated_at: z.string().nullable().optional(),
		cwd: z.string().nullable().optional(),
		git_branch: z.string().nullable().optional(),
		model: z.string().nullable().optional(),
	}),
);

export type RunCli = (
	args: string[],
	env: NodeJS.ProcessEnv,
) => Promise<unknown>;

/** txcript's CLI, bundled beside the transfer helper under its own name. */
export function txcriptCliPath(
	execPath = process.execPath,
	exists: (path: string) => boolean = existsSync,
	platform: NodeJS.Platform = process.platform,
): string {
	return forkToolPath("txcript-cli", execPath, exists, platform);
}

export function runTxcriptCli(binary: string): RunCli {
	return (args, env) =>
		new Promise((resolve, reject) => {
			execFile(
				binary,
				args,
				{ env, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 },
				(error, stdout) => {
					if (error) {
						reject(
							new Error(
								(error as NodeJS.ErrnoException).code === "ENOENT"
									? "session_list_unavailable"
									: "session_list_failed",
							),
						);
						return;
					}
					try {
						resolve(JSON.parse(stdout));
					} catch {
						reject(new Error("session_list_failed"));
					}
				},
			);
		});
}

export interface UnreadableStore {
	agent: ExternalAgent;
	/** The profile folder; null is the default store. */
	accountSelection: string | null;
}

type Harness = keyof typeof AGENT_BY_HARNESS;

/**
 * Agent sessions recorded under a folder, from every local login: the
 * default stores first, then each extra Claude profile and Codex home.
 */
export async function listExternalSessions({
	cwd,
	folders = [cwd],
	claudeProfiles,
	codexHomes,
	run,
	baseEnv = process.env,
	limit = 500,
	previewLimit = 80,
	preview = true,
	onUnreadable,
}: {
	cwd: string;
	/** The project's folders; txcript before fork.8 only reads `cwd`. */
	folders?: string[];
	claudeProfiles: string[];
	codexHomes: string[];
	run: RunCli;
	baseEnv?: NodeJS.ProcessEnv;
	limit?: number;
	/** Reading each chat's first prompt is most of the scan's time. */
	preview?: boolean;
	/** Only the newest chats of each scan get a preview. */
	previewLimit?: number;
	/** Called for each store that could not be listed while others could. */
	onUnreadable?: (store: UnreadableStore) => void;
}): Promise<ExternalSession[]> {
	const { CLAUDE_CONFIG_DIR: _claude, ...env } = baseEnv;
	const scans: {
		harness: Harness;
		env: NodeJS.ProcessEnv;
		selection: string | null;
	}[] = [
		...(Object.keys(AGENT_BY_HARNESS) as Harness[]).map((harness) => ({
			harness,
			env,
			selection: null,
		})),
		...claudeProfiles.map((dir) => ({
			harness: "claude_code" as const,
			env: { ...env, CLAUDE_CONFIG_DIR: dir },
			selection: dir,
		})),
		...codexHomes.map((home) => ({
			harness: "codex" as const,
			env: { ...env, CODEX_HOME: home },
			selection: home,
		})),
	];
	const byIdentity = new Map<string, ExternalSession>();
	// `--under` and `--preview` arrived together in txcript fork.8; an older
	// CLI rejects them and each scan falls back to `--cwd`.
	const list = async (
		scan: (typeof scans)[number],
		count: number,
		extra: string[] = [],
	) => {
		const args = ["list", "--json", "-n", String(count)];
		const from = ["--from", scan.harness];
		const under = folders.flatMap((folder) => ["--under", folder]);
		return listedSchema.parse(
			await run([...args, ...under, ...extra, ...from], scan.env).catch(
				(error: unknown) => {
					if (extra.length > 0) throw error;
					return run([...args, "--cwd", cwd, ...from], scan.env);
				},
			),
		);
	};
	const results = await Promise.allSettled(
		scans.map(async (scan) => {
			const [listed, previewed] = await Promise.all([
				list(scan, limit),
				preview ? list(scan, previewLimit, ["--preview"]).catch(() => []) : [],
			]);
			const previews = new Map(
				previewed.map((entry) => [entry.id, entry.preview]),
			);
			return listed.map((entry) => ({
				...entry,
				preview: previews.get(entry.id) ?? entry.preview,
			}));
		}),
	);
	const failed = results.find((result) => result.status === "rejected");
	if (failed && results.every((result) => result.status === "rejected"))
		throw failed.reason;
	for (const [index, scan] of scans.entries()) {
		const result = results[index];
		if (result?.status !== "fulfilled") {
			onUnreadable?.({
				agent: AGENT_BY_HARNESS[scan.harness],
				accountSelection: scan.selection,
			});
			continue;
		}
		const listed = result.value;
		for (const entry of listed) {
			const agent = AGENT_BY_HARNESS[entry.harness as Harness];
			if (!agent) continue;
			const selection =
				agent === "claude" || agent === "codex" ? scan.selection : null;
			const storeRoot = await externalSessionStore(agent, selection, baseEnv);
			const key = `${agent}:${storeRoot}:${entry.id}`;
			const previous = byIdentity.get(key);
			const latest = entry.updated_at ?? entry.timestamp;
			if (
				previous &&
				Date.parse(previous.updatedAt ?? previous.timestamp) >=
					Date.parse(latest)
			)
				continue;
			byIdentity.set(key, {
				storeRoot,
				agent,
				sessionId: entry.id,
				title: entry.title?.trim() || null,
				preview: entry.preview?.trim() || null,
				timestamp: entry.timestamp,
				updatedAt: entry.updated_at ?? null,
				cwd: entry.cwd ?? null,
				gitBranch: entry.git_branch ?? null,
				model: entry.model ?? null,
				accountSelection:
					agent === "claude" || agent === "codex" ? scan.selection : null,
			});
		}
	}
	const recency = (session: ExternalSession) =>
		Date.parse(session.updatedAt ?? session.timestamp);
	return [...byIdentity.values()].sort((a, b) => recency(b) - recency(a));
}

/** The folders of a repository: its main checkout and every worktree. */
export async function projectFolders(cwd: string): Promise<string[]> {
	const listed = await new Promise<string>((resolve) => {
		execFile(
			"git",
			["worktree", "list", "--porcelain"],
			{ cwd, timeout: 10_000 },
			(error, stdout) => resolve(error ? "" : stdout),
		);
	});
	const folders = new Set([cwd]);
	for (const line of listed.split("\n"))
		if (line.startsWith("worktree "))
			folders.add(
				await realpath(line.slice("worktree ".length)).catch(() =>
					line.slice("worktree ".length),
				),
			);
	return [...folders];
}

/** The folder a session ran in: the deepest one holding its cwd. */
export function folderOf(
	sessionCwd: string | null,
	folders: string[],
): string | null {
	if (!sessionCwd) return null;
	return (
		folders
			.filter(
				(folder) =>
					sessionCwd === folder || sessionCwd.startsWith(`${folder}/`),
			)
			.sort((a, b) => b.length - a.length)[0] ?? null
	);
}

export async function externalSessionStore(
	agent: ExternalAgent,
	selection: string | null,
	env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
	const adapter = TRANSFER_AGENTS[agent];
	const profile =
		selection ??
		(agent === "codex" ? env.CODEX_HOME : undefined) ??
		join(env.HOME || homedir(), adapter.home);
	const store = join(profile, adapter.store);
	return realpath(store).catch(() => store);
}
