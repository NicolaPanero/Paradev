import { boolean, string } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { readText } from "../../../lib/fork/read-text";
import {
	bodyOptions,
	placeOptions,
	pullRequestHost,
	pullRequestLine,
} from "../shared";

export default command({
	description:
		"Push the branch of a workspace and open its pull request. Commit first",
	options: {
		title: string().required().desc("Title"),
		...bodyOptions,
		target: string().desc(
			"Branch that receives the change (default: the main branch of the repository)",
		),
		draft: boolean().desc("Open it as a draft"),
		...placeOptions,
	},
	run: async ({ ctx, options }) => {
		const { client, place } = await pullRequestHost(ctx, options);
		const pr = await client.forkScm.agentOpenPullRequest.mutate({
			workspaceId: place.workspaceId,
			title: options.title,
			description: readText(options.body, options.bodyFile)?.trim() ?? "",
			target: options.target ?? undefined,
			draft: options.draft ?? undefined,
		});
		return {
			data: pr,
			message: [
				pullRequestLine(pr),
				pr.url,
				...(pr.created
					? []
					: ["It was already open. Nothing was pushed or changed."]),
			].join("\n"),
		};
	},
});
