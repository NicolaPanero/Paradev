import { boolean, CLIError, positional, string } from "@superset/cli-framework";
import { readPublicEnv } from "@superset/shared/public-env";
import { command } from "../../../lib/command";
import { agentOptions, chooseAgent } from "../../../lib/fork/agent-choice";
import { readText } from "../../../lib/fork/read-text";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { placeOptions, readWorkspace } from "../shared";

export default command({
	description:
		"Move a chat to another agent: a new chat goes on with a native copy of it, and the first one stays as it is. Without an ID, the chat in which this runs",
	args: [
		positional("chat").desc(
			"Chat ID, from fork-chats find or sessions list (default: this chat)",
		),
	],
	options: {
		to: string()
			.required()
			.desc("Agent that goes on with the chat, such as codex"),
		model: agentOptions.model,
		effort: agentOptions.effort,
		account: agentOptions.account,
		prompt: string().desc(
			"First message to the new agent (default: it waits for the user)",
		),
		promptFile: string().desc("File with the message, or - for stdin"),
		asText: boolean().desc(
			"Start a new chat with the messages as text, for a chat that cannot be copied",
		),
		...placeOptions,
	},
	run: async ({ ctx, args, options }) => {
		const chatId = args.chat as string | undefined;
		const terminalId = readPublicEnv("TERMINAL_ID");
		if (!chatId && !terminalId)
			throw new CLIError(
				"This is not a chat of the app",
				"Pass the ID of the chat, from: paradev fork-chats find",
			);
		const client = await resolveHostClient(ctx, {});
		const { ultracode: _ultracode, ...target } = await chooseAgent(
			client,
			await client.settings.agentConfigs.list.query(),
			{ ...options, agent: options.to },
		);
		const moved = await client.sessionTransfer.agentMoveChat.mutate({
			workspaceId: readWorkspace(
				options,
				"Pass --workspace with an ID from: paradev ws list --local",
			),
			...(chatId ? { chatId } : { terminalId }),
			...target,
			prompt: readText(options.prompt, options.promptFile)?.trim(),
			asText: options.asText ?? undefined,
		});
		if (moved.state === "refused")
			throw new CLIError(
				`The chat did not move to ${moved.agent}: ${moved.reason}`,
				options.asText
					? undefined
					: "With --as-text a new chat gets the messages as text. Ask the user first",
			);
		if (moved.state === "scheduled") {
			const next = `The chat answers now. The new chat with ${moved.agent} opens by itself when this answer ends.`;
			return { data: { ...moved, next }, message: next };
		}
		return {
			data: moved,
			message: options.asText
				? `A new chat with ${moved.agent} has the messages as text. Older messages left out: ${moved.messagesLeftOut}.`
				: `A copy of the chat goes on with ${moved.agent}.`,
		};
	},
});
