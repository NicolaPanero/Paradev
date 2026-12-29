import { z } from "zod";
import {
	forkAgentAccount,
	forkAgentComments,
	forkAgentCreateSubtask,
	forkAgentIssue,
	forkAgentMove,
	forkAgentSearch,
	forkAgentStep,
	forkAgentSubtasks,
	forkAgentTransitions,
	forkAgentUpdate,
	forkIssueRef,
} from "../../../fork-integrations/fork-jira-agent";
import { forkLinkedTasks } from "../../../fork-integrations/fork-jira-workflow";
import { forkServices } from "../../../fork-integrations/fork-services";
import type { HostServiceContext } from "../../../types";
import { forkLocalAutomationProcedure as local } from "./fork-flow-procedures";

const place = z.object({
	site: z.string().trim().min(1).max(300).optional(),
	workspaceId: z.string().min(1).max(200).optional(),
});
const target = place.extend({ issue: z.string().trim().min(1).max(2000) });
const title = z.string().trim().min(1).max(255);
const text = z.string().max(32_000);
const fields = z.record(z.string().min(1).max(200), z.string().max(32_000));

function open(ctx: HostServiceContext, input: z.infer<typeof target>) {
	const { key, site } = forkIssueRef(input.issue);
	const account = forkAgentAccount(ctx, {
		key,
		site: input.site ?? site,
		workspaceId: input.workspaceId,
	});
	return { account, id: account.id, jira: forkServices(ctx).jira, key };
}

/** Jira for the agents of this computer. Each call checks that the user allows it. */
export const forkJiraAgentProcedures = {
	agentLinkedIssues: local
		.input(z.object({ workspaceId: z.string().min(1).max(200) }))
		.query(({ ctx, input }) => {
			forkAgentAccount(ctx);
			return forkLinkedTasks(ctx, input.workspaceId).map(
				({ key, title, url }) => ({ key, title, url }),
			);
		}),
	agentIssue: local.input(target).query(({ ctx, input }) => {
		const { jira, id, key } = open(ctx, input);
		return forkAgentIssue(jira, id, key);
	}),
	agentSubtasks: local
		.input(target.extend({ full: z.boolean().optional() }))
		.query(({ ctx, input }) => {
			const { jira, id, key } = open(ctx, input);
			return forkAgentSubtasks(jira, id, key, input.full);
		}),
	agentComments: local
		.input(target.extend({ limit: z.number().int().min(1).max(100) }))
		.query(({ ctx, input }) => {
			const { jira, id, key } = open(ctx, input);
			return forkAgentComments(jira, id, key, input.limit);
		}),
	agentSearch: local
		.input(
			place.extend({
				jql: z.string().trim().min(1).max(4000),
				limit: z.number().int().min(1).max(50),
			}),
		)
		.query(({ ctx, input }) =>
			forkAgentSearch(
				forkServices(ctx).jira,
				forkAgentAccount(ctx, input).id,
				input.jql,
				input.limit,
			),
		),
	agentTransitions: local.input(target).query(({ ctx, input }) => {
		const { jira, id, key } = open(ctx, input);
		return forkAgentTransitions(jira, id, key);
	}),
	agentComment: local
		.input(target.extend({ body: text.trim().min(1) }))
		.mutation(async ({ ctx, input }) => {
			const { jira, id, key } = open(ctx, input);
			await jira.comment(id, key, input.body);
			return { key };
		}),
	agentStep: local
		.input(target.extend({ step: z.enum(["progress", "review"]) }))
		.mutation(({ ctx, input }) => {
			const { account, key } = open(ctx, input);
			return forkAgentStep(ctx, account, key, input.step);
		}),
	agentMove: local
		.input(
			target.extend({
				to: z.string().trim().min(1).max(200),
				fields: fields.optional(),
			}),
		)
		.mutation(({ ctx, input }) => {
			const { jira, id, key } = open(ctx, input);
			return forkAgentMove(jira, id, key, input.to, input.fields);
		}),
	agentCreateSubtask: local
		.input(
			target.extend({
				title,
				description: text.default(""),
				type: z.string().trim().min(1).max(200).optional(),
				fields: fields.optional(),
			}),
		)
		.mutation(({ ctx, input }) => {
			const { jira, id, key } = open(ctx, input);
			return forkAgentCreateSubtask(jira, id, key, input);
		}),
	agentUpdate: local
		.input(
			target.extend({ title: title.optional(), description: text.optional() }),
		)
		.mutation(({ ctx, input }) => {
			const { jira, id, key } = open(ctx, input);
			return forkAgentUpdate(jira, id, key, {
				title: input.title,
				description: input.description,
			});
		}),
};
