import { createHash, randomUUID } from "node:crypto";
import {
	closeSync,
	constants,
	existsSync,
	fstatSync,
	openSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import type { ForkBotMemory } from "@superset/shared/fork-integrations";
import { and, inArray, isNull } from "drizzle-orm";
import { projects } from "../db/schema";
import { reactivateWorkspace } from "../trpc/router/agents/agents";
import { workspacesRouter } from "../trpc/router/workspaces/workspaces";
import type { HostServiceContext } from "../types";
import { isTombstoned } from "../workspaces/archive-state";
import {
	archiveLocalWorkspace,
	getLocalWorkspace,
} from "../workspaces/local-workspace-store";
import {
	FORK_BOT_MEMORY,
	type ForkBotProject,
	forkBotIdentity,
} from "./fork-bot-prompts";
import { type ForkBotRow, forkBotRow, forkSaveBot } from "./fork-bot-store";

const START =
	"<!-- Paradev writes this part from the settings of the bot. Put your own text below the end mark. -->";
const END = "<!-- End of the part that Paradev writes. -->";
/** A memory longer than this is not copied to the database. */
const MEMORY_CHARS = 100_000;

export function forkBotProjects(
	ctx: Pick<HostServiceContext, "db">,
	ids: string[],
): ForkBotProject[] {
	if (ids.length === 0) return [];
	return ctx.db
		.select()
		.from(projects)
		.where(and(inArray(projects.id, ids), isNull(projects.deletedAt)))
		.all()
		.map((project) => ({
			id: project.id,
			name: project.name || basename(project.repoPath),
			path: project.repoPath,
		}));
}

function read(path: string): string | null {
	if (!existsSync(path)) return null;
	const descriptor = openSync(
		path,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		const info = fstatSync(descriptor);
		if (!info.isFile() || info.nlink !== 1 || info.size > 1024 * 1024)
			throw new Error("Invalid bot file");
		return readFileSync(descriptor, "utf8");
	} finally {
		closeSync(descriptor);
	}
}

function write(path: string, text: string): void {
	if (read(path) === text) return;
	const temporary = `${path}.${randomUUID()}`;
	writeFileSync(temporary, text, { flag: "wx", mode: 0o600 });
	renameSync(temporary, path);
}

/** Puts the identity in its own part of `AGENTS.md`. The rest is of the user. */
export function forkWithBotIdentity(
	before: string | null,
	identity: string,
): string {
	const part = `${START}\n${identity.trim()}\n${END}`;
	const from = before?.indexOf(START) ?? -1;
	const to = before?.lastIndexOf(END) ?? -1;
	if (before && from >= 0 && to > from)
		return before.slice(0, from) + part + before.slice(to + END.length);
	return `${part}\n${before?.trim() ? `\n${before}` : ""}`;
}

export function forkWriteBotFiles(
	folder: string,
	bot: ForkBotRow,
	allowed: ForkBotProject[],
): void {
	const agents = join(folder, "AGENTS.md");
	write(
		agents,
		forkWithBotIdentity(read(agents), forkBotIdentity(bot, allowed)),
	);
	const claude = join(folder, "CLAUDE.md");
	if (!existsSync(claude)) write(claude, "@AGENTS.md\n");
	const memory = join(folder, "MEMORY.md");
	if (!existsSync(memory)) write(memory, bot.memory ?? FORK_BOT_MEMORY);
}

function homeOf(ctx: HostServiceContext, bot: ForkBotRow) {
	const home = bot.workspaceId
		? getLocalWorkspace(ctx.db, bot.workspaceId)
		: undefined;
	return home && !isTombstoned(home) && existsSync(home.worktreePath)
		? home
		: null;
}

/** Writes changed settings to the folder of a bot, when it has one. */
export function forkRefreshBotHome(
	ctx: HostServiceContext,
	bot: ForkBotRow,
): void {
	const home = homeOf(ctx, bot);
	if (home)
		forkWriteBotFiles(
			home.worktreePath,
			bot,
			forkBotProjects(ctx, bot.projectIds),
		);
}

/** The folder of a bot: a session of its own, made when it is not there. */
export async function forkBotHome(
	ctx: HostServiceContext,
	bot: ForkBotRow,
): Promise<{ workspaceId: string; path: string }> {
	let home = homeOf(ctx, bot);
	if (home) reactivateWorkspace(ctx, home);
	else {
		const { workspace } = await workspacesRouter
			.createCaller(ctx)
			.createSession({ id: randomUUID(), name: bot.name });
		home = getLocalWorkspace(ctx.db, workspace.id) ?? null;
		if (!home) throw new Error("The folder of this bot could not be made");
		forkSaveBot(ctx, bot.id, {
			workspaceId: home.id,
			sessionId: null,
			terminalId: null,
		});
	}
	const now = forkBotRow(ctx, bot.id) ?? bot;
	forkWriteBotFiles(
		home.worktreePath,
		now,
		forkBotProjects(ctx, now.projectIds),
	);
	return { workspaceId: home.id, path: home.worktreePath };
}

/** Puts the folder of a deleted bot in the archive, with nothing that runs in it. */
export async function forkLeaveBotHome(
	ctx: HostServiceContext,
	workspaceId: string,
): Promise<void> {
	if (getLocalWorkspace(ctx.db, workspaceId))
		archiveLocalWorkspace(ctx, workspaceId, "tools");
	await ctx.runtime.chat?.().commands.closeScope(workspaceId);
}

const revisionOf = (text: string) =>
	createHash("sha256").update(text).digest("hex").slice(0, 16);

export function forkReadBotMemory(
	ctx: HostServiceContext,
	bot: ForkBotRow,
): ForkBotMemory | null {
	const home = homeOf(ctx, bot);
	if (!home) return null;
	const path = join(home.worktreePath, "MEMORY.md");
	const text = read(path) ?? "";
	return { path, text, revision: revisionOf(text) };
}

/** Saves the memory, or returns null when the bot changed it in the meantime. */
export function forkWriteBotMemory(
	ctx: HostServiceContext,
	bot: ForkBotRow,
	text: string,
	revision: string,
): ForkBotMemory | null {
	const memory = forkReadBotMemory(ctx, bot);
	if (!memory || memory.revision !== revision) return null;
	write(memory.path, text);
	return { path: memory.path, text, revision: revisionOf(text) };
}

/** Keeps a copy of the memory, for a bot that loses its folder. */
export function forkKeepBotMemory(
	ctx: HostServiceContext,
	bot: ForkBotRow,
): void {
	const text = forkReadBotMemory(ctx, bot)?.text;
	if (text && text.length <= MEMORY_CHARS && text !== bot.memory)
		forkSaveBot(ctx, bot.id, { memory: text });
}
