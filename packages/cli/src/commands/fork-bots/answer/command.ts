import { boolean, CLIError, positional, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { resolveHostClient } from "../../../lib/resolve-host-client";
import { localOption } from "../shared";

export default command({
	description: "Give a bot the user's answer to one of its questions",
	args: [
		positional("question").required().desc("Question ID (see: fork-bots get)"),
	],
	options: {
		text: string().desc("What the user answered"),
		close: boolean().desc("Close the question without an answer"),
		...localOption,
	},
	run: async ({ ctx, args, options }) => {
		const answer = options.text?.trim() || null;
		if (!answer === !options.close)
			throw new CLIError("No answer", "Pass --text or --close, not both");
		const client = await resolveHostClient(ctx, {});
		const questionId = args.question as string;
		await client.forkTasks.botAnswer.mutate({ questionId, answer });
		return {
			data: { question: questionId, answered: !!answer },
			message: answer ? "The bot got the answer." : "The question is closed.",
		};
	},
});
