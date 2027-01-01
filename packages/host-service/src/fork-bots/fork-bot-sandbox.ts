import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, sep } from "node:path";
import {
	isWrapperBinDir,
	resolveAgentBinary,
} from "@superset/agent-setup/agent-binary";
import { FULL_ACCESS_CHAT_MODE } from "@superset/chat/protocol";
import type {
	AdapterEvent,
	HarnessAdapter,
	HarnessFactoryOptions,
} from "@superset/chat-runtime";
import {
	FORK_GUARDED_CHAT,
	type ForkBotAgent,
} from "@superset/shared/fork-integrations";
import { and, eq, sql } from "drizzle-orm";
import { ACP_HARNESSES, type AcpHarness } from "../chat-v3/acpCatalogue";
import type { AcpLaunch } from "../chat-v3/acpLaunch";
import { chatAccountKey } from "../chat-v3/forkChatKeepsAccount";
import { readRecovery, writeRecovery } from "../chat-v3/forkQuotaRecoveryStore";
import type { HostDb } from "../db";
import { forkBots, forkBotWork } from "../db/fork-schema";
import { projects, workspaces } from "../db/schema";
import {
	forkBotClient,
	forkBotLauncher,
	forkBotTools,
} from "./fork-bot-client";
import { forkCursorEndpoint } from "./fork-bot-cursor-endpoint";
import { forkModelEndpoint } from "./fork-bot-endpoint";
import { forkBotLogin } from "./fork-bot-login";
import { forkBotProfile, forkSweepBotProfiles } from "./fork-bot-profiles";
import type { ForkBotEndpoint } from "./fork-bot-server";
import { forkInertText } from "./fork-bot-text";
import { FORK_BLOCKED_TURN } from "./fork-bot-turn";
import { forkMarkBotWorktree } from "./fork-bot-worktrees";

/**
 * The modes that never ask: the sandbox sets the limits, and nobody may be there to
 * answer. The other modes of Codex put each command in a sandbox of its own, which
 * macOS refuses inside this one.
 */
const CLIENTS: Record<string, { agent: ForkBotAgent; mode: string }> = {
	"claude-acp": { agent: "claude", mode: "bypassPermissions" },
	"codex-acp": { agent: "codex", mode: "agent-full-access" },
	"cursor-acp": { agent: "cursor-agent", mode: FULL_ACCESS_CHAT_MODE },
	"grok-acp": { agent: "grok", mode: FULL_ACCESS_CHAT_MODE },
};

/** The chats that a protected bot can have. */
export const forkCanProtect = (harness: string | null | undefined) =>
	!!harness && harness in CLIENTS;

function pathRule(path: string) {
	const canonical = realpathSync(path);
	if (
		canonical === "/" ||
		Array.from(canonical).some((char) => char.charCodeAt(0) < 32)
	)
		throw new Error("Invalid sandbox path");
	return `(${statSync(canonical).isDirectory() ? "subpath" : "literal"} ${JSON.stringify(canonical)})`;
}

/** A rule without paths would apply to the whole computer. */
function pathsRule(action: string, paths: string[]) {
	return paths.length ? `(${action} ${paths.map(pathRule).join(" ")})` : "";
}

/**
 * An interpreter could run any script with the rights of the client, so only
 * `sandbox-exec` starts it. Its network is closed to the commands of the agent.
 */
function interpreterRules(command: string, folder: string, network: string) {
	const quoted = JSON.stringify(realpathSync(command));
	return `${pathsRule("allow file-read* file-map-executable", [folder])}
 (allow process-exec* (require-all (literal ${quoted}) (process-path "/usr/bin/sandbox-exec")))
 (allow network-outbound (require-all ${network} (process-path ${quoted})))`;
}

/**
 * Agents, editors and Git hooks run what is in these places without a question, and Git
 * often leaves them out of a review.
 */
function settingsRule(worktree: string) {
	const root = realpathSync(worktree).replace(/[^\w/-]+/g, "[^/]+");
	return `(deny file-write*
 (regex #"^${root}/([.][^/]+/|(node_module|[.]mcp[.]j|opencode[.]j)[^/]*(/|$))")
 (require-all (regex #"^${root}/[.][^/]+$") (require-not (vnode-type REGULAR-FILE))))`;
}

export function forkSandboxProfile({
	read,
	write,
	worktree,
	memory,
	run,
	interpreter,
	port,
}: {
	read: string[];
	write: string[];
	/** A folder of `write` where the settings of other programs stay as they are. */
	worktree?: string;
	/** The folder of a bot that can update its `MEMORY.md`. */
	memory?: string;
	/** The files and folders of the client, the only program next to the tools. */
	run: string[];
	/** A client that is an interpreter and its scripts. */
	interpreter?: { command: string; folder: string };
	port: number;
}) {
	const relay = `(remote tcp "localhost:${port}")`;
	return `(version 1)
 (deny default)
 (import "system.sb")
 (allow process-fork sysctl-read file-read-metadata)
 (allow signal (target same-sandbox))
 (allow file-read* file-map-executable
 (subpath "/bin") (subpath "/usr/bin") (subpath "/usr/lib") (subpath "/System"))
 ${pathsRule("allow file-read*", read)}
 ${pathsRule("allow file-read* file-write*", [...write, ...(memory ? [join(memory, "MEMORY.md")] : [])])}
 ${memory ? `(allow file-read* file-write* (require-all ${pathRule(memory)} (regex #"/MEMORY[.]md[.]tmp[.][0-9a-f.]+$")))` : ""}
 ${pathsRule("allow file-read* file-map-executable process-exec*", run)}
 ${pathsRule("allow process-exec*", forkBotTools())}
 ${pathsRule("deny file-map-executable process-exec*", write)}
 ${worktree ? settingsRule(worktree) : ""}
 (deny file-read-data file-write*
 (regex #"/[.](env([.][^/]*)?|npmrc|netrc|git-credentials)$")
 (regex #"/[.](ssh|aws|gnupg|git)(/|$)")
 (regex #"/[^/]*[.](key|pem|p12|pfx)$"))
 ${interpreter ? interpreterRules(interpreter.command, interpreter.folder, relay) : `(allow network-outbound ${relay})`}`;
}

function botScope(db: HostDb, id: string) {
	const owner = db
		.select()
		.from(forkBots)
		.where(eq(forkBots.workspaceId, id))
		.get();
	if (owner) return { bot: owner, work: null };
	const work = db
		.select()
		.from(forkBotWork)
		.where(eq(forkBotWork.workspaceId, id))
		.get();
	if (!work) return null;
	const bot = db
		.select()
		.from(forkBots)
		.where(eq(forkBots.id, work.botId))
		.get();
	if (!bot) throw new Error("Bot no longer available");
	return { bot, work };
}

/** Counts model requests of today. A negative `change` takes back what had no answer. */
export function forkCountModelRequests(
	db: HostDb,
	id: string,
	generation: number,
	now: number,
	change: number,
) {
	const day = new Date(now).toDateString();
	const used = sql`case when ${forkBots.requestsOn}=${day} then ${forkBots.requests} else 0 end`;
	return (
		db
			.update(forkBots)
			.set({ requests: sql`max((${used})+${change},0)`, requestsOn: day })
			.where(
				and(
					eq(forkBots.id, id),
					eq(forkBots.generation, generation),
					eq(forkBots.stopped, false),
					change > 0
						? sql`(${used})+${change}<=${forkBots.maxRequests}`
						: undefined,
				),
			)
			.run().changes === 1
	);
}

/** The program that a normal chat would start, without the wrapper of Paradev. */
function clientOf(agent: ForkBotAgent, launch: AcpLaunch): string | undefined {
	const { command } = launch.identity;
	return isAbsolute(command) && !isWrapperBinDir(dirname(command))
		? command
		: resolveAgentBinary(agent, launch.env.PATH ?? "")?.path;
}

function protectedClient(harness: string) {
	const client = CLIENTS[harness];
	if (!client)
		throw new Error("Protected bots need Claude, Codex, Cursor or Grok");
	return client;
}

/** The history of a protected chat is in the home of its bot, whichever account it uses. */
export function forkKeepsOwnHistory(db: HostDb, workspaceId: string): boolean {
	const scope = botScope(db, workspaceId);
	return !!scope && scope.bot.profile !== "full";
}

/** Says why a protected bot cannot use an account, before its chat closes for it. */
export async function forkAssertBotAccount(
	db: HostDb,
	workspaceId: string,
	agent: "claude" | "codex",
	selection: string | null,
): Promise<void> {
	if (!forkKeepsOwnHistory(db, workspaceId)) return;
	await forkBotLogin(
		agent,
		{
			[agent === "claude" ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME"]:
				selection ?? undefined,
		},
		{ routed: async () => false },
	);
}

/** A chat keeps the account it was opened with, also when it starts again. */
function chatAccount(db: HostDb, options: HarnessFactoryOptions) {
	const { agent } = protectedClient(options.harness);
	if (agent !== "claude" && agent !== "codex")
		return { accountSelection: undefined, remember() {} };
	const key = (nativeId: string) => chatAccountKey(agent, nativeId);
	const nativeId = (options.resume ?? options.fork)?.harnessSessionId;
	const saved =
		nativeId && options.accountSelection === undefined
			? readRecovery(db, options.scopeId, key(nativeId))
			: undefined;
	const accountSelection = saved?.hasSelection
		? saved.accountSelection
		: options.accountSelection;
	return {
		accountSelection,
		remember(nativeSessionId: string) {
			if (accountSelection === undefined) return;
			writeRecovery(db, options.scopeId, key(nativeSessionId), {
				hasSelection: true,
				nativeSessionId,
				accountSelection,
			});
		},
	};
}

/** The runtime adds it to an error about a sign-in. A bot has no terminal for that. */
const TERMINAL_ADVICE =
	". Sign in to the agent in a terminal, then reopen this chat.";

function withoutAdvice(event: AdapterEvent): AdapterEvent {
	if (event.kind !== "item" || event.item.kind !== "notice") return event;
	const text = String(event.item.text ?? "").replace(TERMINAL_ADVICE, "");
	return { ...event, item: { ...event.item, text } };
}

/**
 * With one mode on offer, the chat shows no choice. With the time of the reset, it
 * can go on by itself after a usage limit. A client whose token ended stops, so that
 * the next message starts one with the new token.
 */
async function* protectedEvents(
	events: AsyncIterable<AdapterEvent>,
	mode: string,
	relay: () => ForkBotEndpoint | undefined,
	opened: (nativeSessionId: string) => void,
	stop: () => Promise<void>,
): AsyncGenerator<AdapterEvent> {
	const inert = forkInertText();
	for await (const event of events) {
		const ended = relay()?.tokenEnded?.();
		if (ended && event.kind === "turn" && event.turn.status === "failed") {
			const error = {
				message: ended,
				kind: "unknown" as const,
				...FORK_BLOCKED_TURN,
			};
			yield { ...event, turn: { ...event.turn, error } };
			yield { kind: "session", session: { status: "dead" } };
			return stop();
		}
		if (event.kind !== "session") {
			yield inert(withoutAdvice(event));
			continue;
		}
		const session = { ...event.session };
		session.availableModes &&= session.availableModes.filter(
			({ id }) => id === mode,
		);
		session.usageLimit &&= {
			resetsAtMs: relay()?.resetsAtMs(),
			...session.usageLimit,
		};
		if (session.harnessSessionId) opened(session.harnessSessionId);
		yield { ...event, session };
	}
}

export function forkBotSandbox(db: HostDb, options: HarnessFactoryOptions) {
	const scope = botScope(db, options.scopeId);
	if (!scope) return null;
	const { bot, work } = scope;
	const full = bot.profile === "full";
	const account = full ? null : chatAccount(db, options);
	let endpoint: ForkBotEndpoint | undefined;
	let disposed = false;
	const verify = () => {
		const current = botScope(db, options.scopeId);
		if (current?.bot.stopped)
			throw new Error("This bot is stopped. Resume it first.");
		if (
			disposed ||
			!current ||
			current.bot.id !== bot.id ||
			current.bot.generation !== bot.generation
		)
			throw new Error("Bot permissions changed");
		if (
			work &&
			(!current.bot.projectIds.includes(work.projectId) ||
				current.bot.readOnlyProjects.includes(work.projectId) ||
				current.bot.profile === "observer")
		)
			throw new Error("Project access revoked");
	};
	return {
		protected: !full,
		/** Without a terminal, nothing moves the chat to another account by itself. */
		options: account
			? {
					...options,
					terminalId: undefined,
					accountSelection: account.accountSelection,
				}
			: options,
		entry(config: AcpHarness): AcpHarness {
			if (full) return config;
			const { agent, mode } = protectedClient(options.harness);
			return {
				...config,
				authMethodId: agent === "codex" ? "api-key" : config.authMethodId,
				replanFromModeId: undefined,
				startModeId: mode,
			};
		},
		wrap(adapter: HarnessAdapter) {
			adapter.forkState = FORK_GUARDED_CHAT;
			const dispose = adapter.dispose.bind(adapter);
			adapter.dispose = async () => {
				disposed = true;
				endpoint?.close();
				await dispose();
			};
			const { mode } = protectedClient(options.harness);
			const start = adapter.start.bind(adapter);
			adapter.start = ({
				mcpServers: _servers,
				additionalDirectories: _folders,
				...chosen
			}) =>
				protectedEvents(
					start({ ...chosen, modeId: mode }),
					mode,
					() => endpoint,
					(nativeSessionId) => account?.remember(nativeSessionId),
					() => adapter.dispose(),
				);
			const setMode = adapter.setMode.bind(adapter);
			adapter.setMode = async (next) => next === mode && setMode(next);
			return adapter;
		},
		async launch(launch: AcpLaunch) {
			verify();
			if (full) return launch;
			if (process.platform !== "darwin" || !existsSync("/usr/bin/sandbox-exec"))
				throw new Error("Protected bots require the macOS sandbox");
			const { agent } = protectedClient(options.harness);
			const binary = clientOf(agent, launch);
			const data =
				launch.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
			const client =
				binary &&
				(await forkBotClient(
					agent,
					binary,
					agent === "claude" ? join(data, "claude", "versions") : undefined,
				));
			if (!client)
				throw new Error(
					`Protected bots need the official client of ${agent}. Install it again and retry.`,
				);
			const login = await forkBotLogin(agent, launch.env, { binary });
			const workspace = db
				.select()
				.from(workspaces)
				.where(eq(workspaces.id, options.scopeId))
				.get();
			const cwd = realpathSync(options.cwd);
			if (
				!workspace ||
				realpathSync(workspace.worktreePath) !== cwd ||
				workspace.projectId !== (work?.projectId ?? null)
			)
				throw new Error("Invalid bot workspace");
			const read: string[] = [cwd];
			const projectIds = work ? [work.projectId] : bot.projectIds;
			const roots = new Map<string, string>();
			for (const id of projectIds) {
				const project = db
					.select()
					.from(projects)
					.where(eq(projects.id, id))
					.get();
				if (!project || project.deletedAt)
					throw new Error("Project no longer available");
				const root = realpathSync(project.repoPath);
				roots.set(id, root);
				if (work && (root === cwd || root.startsWith(cwd + sep)))
					throw new Error("A separate worktree is required");
				if (!work) read.push(root);
			}
			void forkSweepBotProfiles(db, bot.scope);
			const home = forkBotProfile(bot, options.scopeId, agent);
			if (work) forkMarkBotWorktree(db, options.scopeId);
			const memory = !work && bot.profile !== "observer" ? cwd : undefined;
			if (memory) {
				const file = join(memory, "MEMORY.md");
				if (realpathSync(file) !== file) throw new Error("Invalid bot memory");
			}
			const checkAccess = () => {
				verify();
				for (const [id, root] of roots) {
					const current = db
						.select()
						.from(projects)
						.where(eq(projects.id, id))
						.get();
					if (
						!current ||
						current.deletedAt ||
						realpathSync(current.repoPath) !== root
					)
						throw new Error("Project access changed");
				}
			};
			const count = (change: number) => {
				if (change > 0) checkAccess();
				const { id, generation } = bot;
				return forkCountModelRequests(db, id, generation, Date.now(), change);
			};
			endpoint =
				agent === "cursor-agent"
					? forkCursorEndpoint(login, count)
					: forkModelEndpoint(agent, login, count);
			try {
				const { port, url, token } = await endpoint.listen();
				verify();
				const settings = await login.setUp({ home, url, token });
				verify();
				const launcher = forkBotLauncher();
				const { executableEnv } = ACP_HARNESSES[options.harness] ?? {};
				const env: NodeJS.ProcessEnv = {
					...settings,
					HOME: home,
					TMPDIR: home,
					PATH: "/usr/bin:/bin",
					LANG: "en_US.UTF-8",
					GIT_CONFIG_GLOBAL: "/dev/null",
					ELECTRON_RUN_AS_NODE: "1",
					PARADEV_BOT_CLIENT: client.command,
					PARADEV_BOT_SANDBOX: forkSandboxProfile({
						read,
						write: work ? [home, cwd] : [home],
						worktree: work ? cwd : undefined,
						memory,
						run: [...client.paths, ...(login.folders ?? [])],
						interpreter: client.interpreted
							? { command: client.command, folder: client.interpreted }
							: undefined,
						port,
					}),
					...(login.tokenFile
						? { PARADEV_BOT_TOKEN_FILE: login.tokenFile }
						: {}),
					...(agent === "claude" ? { XDG_DATA_HOME: data } : {}),
					...(executableEnv ? { [executableEnv]: launcher } : {}),
				};
				const started = { ...launch, env, loginCommand: undefined };
				return executableEnv
					? started
					: {
							...started,
							command: launcher,
							args: [...client.args, ...launch.args],
						};
			} catch (error) {
				endpoint.close();
				throw error;
			}
		},
	};
}
