import { readFileSync } from "node:fs";
import { boolean, CLIError, string } from "@superset/cli-framework";
import { readPublicEnv } from "@superset/shared/public-env";
import type { CliContext } from "../../lib/command";
import { resolveHostClient } from "../../lib/resolve-host-client";

export const botOptions = {
	workspace: string().desc("Home workspace of the bot (default: this one)"),
	local: boolean().desc("The bot is on this machine (always the case)"),
};

export const promptOptions = {
	prompt: string().desc("Prompt for the agent"),
	promptFile: string().desc("Path to a file containing the prompt"),
};

/** The home of the bot that runs this command, and its host. */
export async function botHome(
	ctx: CliContext,
	options: { workspace?: string | null },
) {
	const workspaceId = options.workspace ?? readPublicEnv("WORKSPACE_ID");
	if (!workspaceId)
		throw new CLIError(
			"No workspace",
			"Run this command from the chat of a bot, or pass --workspace",
		);
	return { workspaceId, client: await resolveHostClient(ctx, {}) };
}

export function readPrompt(options: {
	prompt?: string | null;
	promptFile?: string | null;
}): string {
	const prompt =
		options.prompt ??
		(options.promptFile ? readFileSync(options.promptFile, "utf-8") : "");
	if (!prompt.trim())
		throw new CLIError("No prompt", "Pass --prompt or --prompt-file");
	return prompt.trim();
}
