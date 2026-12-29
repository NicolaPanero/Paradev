import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { resolveAmbientCodexHome } from "@superset/agent-setup";
import { z } from "zod";
import { forkAccountRegistry } from "../trpc/router/usage/fork-account-registry";
import { assertIsolatedAccount } from "../trpc/router/usage/fork-isolated-accounts";
import { moveClaudeSession } from "./forkMoveClaudeSession";
import { moveCodexSession } from "./forkMoveCodexSession";

type Agent = "claude" | "codex";

const defaults = {
	home: homedir,
	codexHome: resolveAmbientCodexHome,
	profiles: (agent: Agent) =>
		forkAccountRegistry()
			.list()
			.filter((profile) => profile.agent === agent)
			.map((profile) => profile.selection),
	validate: assertIsolatedAccount,
};

export async function forkRecoverChatAccount(
	{
		agent,
		sessionId,
		target,
		sources,
		strictResume,
	}: {
		agent: Agent;
		sessionId?: string;
		target: string | null | undefined;
		sources: (string | null | undefined)[];
		strictResume?: boolean;
	},
	deps = defaults,
): Promise<string> {
	if (!strictResume || !sessionId || !z.guid().safeParse(sessionId).success)
		throw new Error("session_not_found");
	if (!target) throw new Error("account_selection_unavailable");
	await deps.validate(agent, target);

	const home = deps.home();
	const prefix = `.${agent}`;
	const cliHome = agent === "codex" ? deps.codexHome(home) : join(home, prefix);
	const directories = new Set([
		cliHome,
		...deps.profiles(agent),
		...(await readdir(home, { withFileTypes: true }))
			.filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix))
			.map((entry) => join(home, entry.name)),
		target,
	]);

	if (agent === "claude") {
		const result = await moveClaudeSession({
			sessionId,
			configDirs: [...directories],
			targetDir: target,
		});
		if (result.moved || result.reason === "same_account") return target;
	} else {
		const preferred = sources
			.map((source) => (source === null ? cliHome : source))
			.filter(
				(source): source is string =>
					source !== undefined && directories.has(source),
			);
		for (const sourceDir of new Set([...preferred, target, ...directories])) {
			try {
				await moveCodexSession({ sessionId, sourceDir, targetDir: target });
				return target;
			} catch (error) {
				if (
					(error as NodeJS.ErrnoException).code !== "ENOENT" &&
					(error as Error).message !== "session_not_found"
				)
					throw error;
			}
		}
	}
	throw new Error("session_not_found");
}
