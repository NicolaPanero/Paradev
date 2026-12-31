import { command } from "../../../lib/command";
import {
	placeOptions,
	pullRequestArg,
	pullRequestHost,
	pullRequestLine,
} from "../shared";

export default command({
	description:
		"Read a pull request: description, reviewers and state of the checks",
	args: [pullRequestArg],
	options: placeOptions,
	run: async ({ ctx, args, options }) => {
		const { client, place } = await pullRequestHost(ctx, options, args.number);
		const pr = await client.forkScm.agentPullRequest.query(place);
		return {
			data: pr,
			message: [
				pullRequestLine(pr),
				pr.url,
				...pr.reviewers.map(({ name, state }) => `Reviewer ${name}: ${state}`),
				...pr.checks.map(({ name, state }) => `Check ${name}: ${state}`),
				"",
				pr.description,
			].join("\n"),
		};
	},
});
