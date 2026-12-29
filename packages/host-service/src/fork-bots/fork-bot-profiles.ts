import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, realpathSync, renameSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { resolveAppHomeDir } from "@superset/agent-setup";
import {
	FORK_BOT_AGENTS,
	type ForkBotAgent,
} from "@superset/shared/fork-integrations";
import { eq, or } from "drizzle-orm";
import type { HostDb } from "../db";
import { forkBots, forkBotWork } from "../db/fork-schema";
import { workspaces } from "../db/schema";
import type { ForkBotRow } from "./fork-bot-store";

/** Short, because the path of a socket in a home has a limit of about 100 characters. */
const hash = (value: unknown, length: number) =>
	createHash("sha256")
		.update(JSON.stringify(value))
		.digest("hex")
		.slice(0, length);

/** The hosts of other organizations keep theirs in the same app folder. */
const folderOf = (organizationId: string) =>
	join(resolveAppHomeDir(), "fork", "bot-profiles", hash(organizationId, 8));

const nameOf = (bot: ForkBotRow, workspaceId: string, agent: ForkBotAgent) =>
	hash([bot.id, bot.generation, workspaceId, agent], 16);

/** The private home of a protected agent, with its settings and history. */
export function forkBotProfile(
	bot: ForkBotRow,
	workspaceId: string,
	agent: ForkBotAgent,
) {
	const folder = folderOf(bot.scope);
	mkdirSync(folder, { recursive: true, mode: 0o700 });
	const home = join(realpathSync(folder), nameOf(bot, workspaceId, agent));
	mkdirSync(home, { recursive: true, mode: 0o700 });
	if (realpathSync(home) !== home) throw new Error("Invalid bot home");
	return home;
}

/** Deletes the homes that no chat can open again. */
export async function forkSweepBotProfiles(db: HostDb, organizationId: string) {
	const folder = folderOf(organizationId);
	const open = db
		.select({ bot: forkBots, workspaceId: workspaces.id })
		.from(forkBots)
		.leftJoin(forkBotWork, eq(forkBotWork.botId, forkBots.id))
		.innerJoin(
			workspaces,
			or(
				eq(workspaces.id, forkBots.workspaceId),
				eq(workspaces.id, forkBotWork.workspaceId),
			),
		)
		.where(eq(forkBots.scope, organizationId))
		.all();
	const keep = new Set(
		open.flatMap(({ bot, workspaceId }) =>
			FORK_BOT_AGENTS.map((agent) => nameOf(bot, workspaceId, agent)),
		),
	);
	let names: string[];
	try {
		names = readdirSync(folder);
	} catch {
		return;
	}
	await Promise.all(
		names
			.filter((name) => !keep.has(name))
			.map(async (name) => {
				// The sandbox of an agent that still runs has no access to the new name.
				const old = join(folder, randomUUID());
				try {
					renameSync(join(folder, name), old);
					await rm(old, { recursive: true, force: true });
				} catch {
					// The next sweep tries again.
				}
			}),
	);
}
