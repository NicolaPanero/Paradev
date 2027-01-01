import { positional, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { readText } from "../../../lib/fork/read-text";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { placeOptions, readWorkspace } from "../shared";

export default command({
	description:
		"Open a chat again in the app, with the agent and the account it had, in the workspace of its folder",
	args: [positional("chat").required().desc("Chat ID (see: fork-chats find)")],
	options: {
		prompt: string().desc("First message in the opened chat"),
		promptFile: string().desc("File with the message, or - for stdin"),
		...placeOptions,
	},
	run: async ({ ctx, args, options }) => {
		const client = await resolveHostClient(ctx, {});
		const opened = await client.sessionTransfer.agentOpenChat.mutate({
			workspaceId: readWorkspace(
				options,
				"Pass --workspace with an ID from: paradev ws list --local",
			),
			chatId: args.chat as string,
			prompt: readText(options.prompt, options.promptFile)?.trim(),
		});
		return {
			data: opened,
			message:
				opened.state === "running"
					? `The chat is already open with ${opened.agent}. Nothing was started.`
					: `The chat goes on with ${opened.agent}.`,
		};
	},
});
