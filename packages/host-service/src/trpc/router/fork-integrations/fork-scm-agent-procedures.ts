import { z } from "zod";
import {
	forkAgentEditPullRequest,
	forkAgentOpenPullRequest,
	forkAgentPullRequest,
	forkAgentPullRequestComments,
	forkAgentPullRequestDiff,
	forkAgentPullRequests,
	forkAgentReview,
} from "../../../fork-integrations/fork-scm-agent";
import { forkLocalAutomationProcedure as local } from "./fork-flow-procedures";

const workspace = z.object({ workspaceId: z.string().min(1).max(200) });
const place = workspace.extend({
	number: z.number().int().positive().optional(),
});
const title = z.string().trim().min(1).max(500);
const text = z.string().max(65_000);
const body = text.trim().min(1);
const commentId = z.string().regex(/^\d{1,20}$/);

/** Pull requests for the agents of this computer. Each call checks the switch. */
export const forkScmAgentProcedures = {
	agentPullRequests: local
		.input(
			workspace.extend({
				state: z.enum(["open", "closed", "all"]).default("open"),
			}),
		)
		.query(({ ctx, input }) => forkAgentPullRequests(ctx, input)),
	agentPullRequest: local
		.input(place)
		.query(({ ctx, input }) => forkAgentPullRequest(ctx, input)),
	agentPullRequestComments: local
		.input(place)
		.query(({ ctx, input }) => forkAgentPullRequestComments(ctx, input)),
	agentPullRequestDiff: local
		.input(place)
		.query(({ ctx, input }) => forkAgentPullRequestDiff(ctx, input)),
	agentOpenPullRequest: local
		.input(
			workspace.extend({
				title,
				description: text.default(""),
				target: z.string().trim().min(1).max(250).optional(),
				draft: z.boolean().optional(),
			}),
		)
		.mutation(({ ctx, input }) => forkAgentOpenPullRequest(ctx, input)),
	agentEditPullRequest: local
		.input(
			place.extend({
				title: title.optional(),
				description: text.optional(),
				draft: z.boolean().optional(),
			}),
		)
		.mutation(({ ctx, input }) => forkAgentEditPullRequest(ctx, input, input)),
	agentReview: local
		.input(
			place.extend({
				review: z.discriminatedUnion("action", [
					z.object({
						action: z.literal("comment"),
						body,
						path: z.string().min(1).max(2000).optional(),
						line: z.number().int().positive().optional(),
					}),
					z.object({ action: z.literal("reply"), body, commentId }),
					z.object({ action: z.enum(["resolve", "unresolve"]), commentId }),
				]),
			}),
		)
		.mutation(({ ctx, input }) => forkAgentReview(ctx, input, input.review)),
};
