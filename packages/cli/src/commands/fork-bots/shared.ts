import { boolean, CLIError, positional, string } from "@superset/cli-framework";
import { readPublicEnv } from "@superset/shared/public-env";
import type { CliContext } from "../../lib/command";
import { readAccountLabels } from "../../lib/fork/agent-choice";
import { botAccess } from "../../lib/fork/bot-access";
import { botDetails } from "../../lib/fork/bot-view";
import { findBot, type HostLists } from "../../lib/fork/host-lists";
import { readText } from "../../lib/fork/read-text";
import type { HostServiceClient } from "../../lib/host-target";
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
	const prompt = readText(options.prompt, options.promptFile)?.trim();
	if (!prompt)
		throw new CLIError("No prompt", "Pass --prompt or --prompt-file");
	return prompt;
}

export const botArg = positional("bot")
	.required()
	.desc("Bot, by name or ID (see: fork-bots list)");
export const localOption = { local: botOptions.local };

/** One of the user's bots, for the commands that do not run in its chat. */
export async function openBot(ctx: CliContext, wanted: string) {
	const client = await resolveHostClient(ctx, {});
	const bots = await client.forkTasks.botList.query();
	return { client, bot: findBot({ bots }, wanted) };
}

export async function showBot(
	client: HostServiceClient,
	lists: HostLists,
	id: string,
) {
	const [bot, accounts] = await Promise.all([
		client.forkTasks.botGet.query({ id }),
		readAccountLabels(client),
	]);
	return botDetails(
		bot,
		lists,
		accounts,
		await botAccess(client, lists, accounts, bot),
	);
}
