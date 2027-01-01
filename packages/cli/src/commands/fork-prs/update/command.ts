import { boolean, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { readText } from "../../../lib/fork/read-text";
import {
	bodyOptions,
	placeOptions,
	pullRequestArg,
	pullRequestHost,
	pullRequestLine,
} from "../shared";

export default command({
	description: "Change the title, the description or the draft state",
	args: [pullRequestArg],
	options: {
		title: string().desc("New title"),
		...bodyOptions,
		draft: boolean().desc("Make it a draft. --no-draft makes it ready"),
		...placeOptions,
	},
	run: async ({ ctx, args, options }) => {
		const { client, place } = await pullRequestHost(ctx, options, args.number);
		const pr = await client.forkScm.agentEditPullRequest.mutate({
			...place,
			title: options.title ?? undefined,
			description: readText(options.body, options.bodyFile)?.trim(),
			draft: options.draft ?? undefined,
		});
		return { data: pr, message: `${pullRequestLine(pr)}\n${pr.url}` };
	},
});
