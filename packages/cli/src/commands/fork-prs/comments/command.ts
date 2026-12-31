import { boolean } from "@superset/cli-framework";
import { command } from "../../../lib/command";
import { placeOptions, pullRequestArg, pullRequestHost } from "../shared";

export default command({
	description:
		"Read the comments of a pull request, with their files and lines",
	args: [pullRequestArg],
	options: {
		open: boolean().desc("Only the threads that nobody closed"),
		...placeOptions,
	},
	run: async ({ ctx, args, options }) => {
		const { client, place } = await pullRequestHost(ctx, options, args.number);
		const { comments, ...rest } =
			await client.forkScm.agentPullRequestComments.query(place);
		const closed = new Set(
			comments.flatMap(({ id, resolved }) => (resolved ? id : [])),
		);
		const parents = new Map(comments.map(({ id, parentId }) => [id, parentId]));
		const isClosed = (id: string | undefined): boolean =>
			!!id && (closed.has(id) || isClosed(parents.get(id)));
		const shown = comments.filter(({ id }) => !options.open || !isClosed(id));
		return {
			data: { ...rest, comments: shown },
			message:
				shown
					.map((comment) =>
						[
							[
								comment.id,
								comment.author,
								comment.createdAt,
								comment.path && `${comment.path}:${comment.line ?? ""}`,
								comment.parentId && `answers ${comment.parentId}`,
								isClosed(comment.id) && "closed",
							]
								.filter(Boolean)
								.join("  "),
							comment.body,
						].join("\n"),
					)
					.join("\n\n") || "No comments.",
		};
	},
});
