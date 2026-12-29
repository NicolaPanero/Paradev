import type {
	ForkFlowTicketTarget,
	ForkSentryIssue,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
	forkTicketFields,
	forkTicketTypes,
} from "../../../fork-integrations/fork-jira-create";
import { forkSentrySearchSchema } from "../../../fork-integrations/fork-sentry-source";
import { forkServices } from "../../../fork-integrations/fork-services";
import { machineOnlyProcedure } from "../../index";

export { forkSentrySearchSchema };

const connectionId = z.string().min(1).max(200);
const connection = z.object({ connectionId });
const project = connection.extend({
	projectKey: z.string().trim().min(1).max(100),
});
export const forkTicketTargetSchema = project.extend({
	issueTypeId: z.string().trim().min(1).max(100),
	issueTypeName: z.string().trim().max(250).optional(),
	fields: z.record(z.string().max(200), z.unknown()),
}) satisfies z.ZodType<ForkFlowTicketTarget>;

const PREVIEW_LIMIT = 100;
const PREVIEW_ITEMS = 8;
const WEEK_MS = 7 * 24 * 60 * 60_000;

const local = machineOnlyProcedure.use(({ ctx, next }) => {
	if (ctx.isLocalCaller === false)
		throw new TRPCError({
			code: "FORBIDDEN",
			message: "Manage flows on the host computer",
		});
	return next({ ctx });
});

export interface ForkSentryPreview {
	items: ForkSentryIssue[];
	total: number;
	/** There are more matches than `total`. */
	more: boolean;
	/** Matches seen for the first time in the last 7 days. */
	week: number;
}

export const forkSentryProcedures = {
	sentryProjects: local
		.input(connection)
		.query(({ ctx, input }) =>
			forkServices(ctx).sentry.projects(input.connectionId),
		),
	sentryViews: local
		.input(connection)
		.query(({ ctx, input }) =>
			forkServices(ctx).sentry.views(input.connectionId),
		),
	sentryPreview: local
		.input(connection.extend({ search: forkSentrySearchSchema }))
		.query(async ({ ctx, input }): Promise<ForkSentryPreview> => {
			const issues = await forkServices(ctx).sentry.search(
				input.connectionId,
				input.search,
				PREVIEW_LIMIT,
			);
			const since = Date.now() - WEEK_MS;
			return {
				items: issues.slice(0, PREVIEW_ITEMS),
				total: issues.length,
				more: issues.length >= PREVIEW_LIMIT,
				week: issues.filter((issue) => Date.parse(issue.firstSeen) >= since)
					.length,
			};
		}),
	ticketTypes: local
		.input(project)
		.query(({ ctx, input }) =>
			forkTicketTypes(
				forkServices(ctx).jira,
				input.connectionId,
				input.projectKey,
			),
		),
	ticketFields: local
		.input(project.extend({ issueTypeId: z.string().trim().min(1).max(100) }))
		.query(({ ctx, input }) =>
			forkTicketFields(
				forkServices(ctx).jira,
				input.connectionId,
				input.projectKey,
				input.issueTypeId,
			),
		),
};
