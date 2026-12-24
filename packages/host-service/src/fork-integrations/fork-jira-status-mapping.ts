import {
	FORK_JIRA_KEEP,
	type ForkJiraStart,
	type ForkJiraWorkflow,
} from "@superset/shared/fork-integrations";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import {
	forkJiraStatusMappings,
	forkExternalTaskLinks as links,
} from "../db/fork-schema";
import type { HostServiceContext } from "../types";

type Ctx = Pick<HostServiceContext, "db" | "organizationId">;
export interface ForkJiraStatusMapping {
	progressStatusId: string | null;
	reviewStatusId: string | null;
}

export function forkJiraProjectKey(issueKey: string): string {
	return issueKey.slice(0, issueKey.lastIndexOf("-"));
}

export function forkJiraWorkflow(
	ctx: Ctx,
	connectionId: string,
	projectKey: string,
): ForkJiraWorkflow {
	const row = readMapping(ctx, connectionId, projectKey);
	const progress = row?.progressStatusId ?? null;
	return {
		progress,
		review: row?.reviewStatusId ?? null,
		...(row?.events ?? {
			link: FORK_JIRA_KEEP,
			automation: progress,
			merge: FORK_JIRA_KEEP,
		}),
	};
}

export function forkAutomationStatus(
	ctx: Ctx,
	connectionId: string,
	key: string,
	start: ForkJiraStart,
) {
	const projectKey = forkJiraProjectKey(key);
	if (start === "keep") return FORK_JIRA_KEEP;
	if (start === "inherit")
		return forkJiraWorkflow(ctx, connectionId, projectKey).automation;
	return start.projectKey === projectKey ? start.statusId : FORK_JIRA_KEEP;
}

function readMapping(ctx: Ctx, connectionId: string, projectKey: string) {
	return ctx.db
		.select()
		.from(forkJiraStatusMappings)
		.where(
			and(
				eq(forkJiraStatusMappings.scope, ctx.organizationId),
				eq(forkJiraStatusMappings.connectionId, connectionId),
				eq(forkJiraStatusMappings.projectKey, projectKey),
			),
		)
		.get();
}
export function forkJiraStatusMapping(
	ctx: Ctx,
	connectionId: string,
	projectKey: string,
): ForkJiraStatusMapping | null {
	const row = readMapping(ctx, connectionId, projectKey);
	return row
		? {
				progressStatusId: row.progressStatusId,
				reviewStatusId: row.reviewStatusId,
			}
		: null;
}

export function forkSetJiraStatusMapping(
	ctx: Pick<HostServiceContext, "db" | "organizationId">,
	input: {
		connectionId: string;
		projectKey: string;
		events?: Pick<ForkJiraWorkflow, "link" | "automation" | "merge">;
	} & ForkJiraStatusMapping,
): void {
	const where = and(
		eq(forkJiraStatusMappings.scope, ctx.organizationId),
		eq(forkJiraStatusMappings.connectionId, input.connectionId),
		eq(forkJiraStatusMappings.projectKey, input.projectKey),
	);
	if (
		!input.events &&
		!input.progressStatusId &&
		!input.reviewStatusId &&
		!ctx.db.select().from(forkJiraStatusMappings).where(where).get()?.events
	) {
		ctx.db.delete(forkJiraStatusMappings).where(where).run();
		return;
	}
	const values = {
		...(input.events ? { events: input.events } : {}),
		progressStatusId: input.progressStatusId,
		reviewStatusId: input.reviewStatusId,
	};
	ctx.db
		.insert(forkJiraStatusMappings)
		.values({
			scope: ctx.organizationId,
			connectionId: input.connectionId,
			projectKey: input.projectKey,
			...values,
		})
		.onConflictDoUpdate({
			target: [
				forkJiraStatusMappings.scope,
				forkJiraStatusMappings.connectionId,
				forkJiraStatusMappings.projectKey,
			],
			set: values,
		})
		.run();

	if (input.events?.merge === FORK_JIRA_KEEP) {
		const scope = eq(links.scope, ctx.organizationId);
		const keys = ctx.db
			.select({ task: links.task, taskKey: links.taskKey })
			.from(links)
			.where(and(scope, isNotNull(links.openPrUrl)))
			.all()
			.filter(
				({ task }) =>
					task.connectionId === input.connectionId &&
					forkJiraProjectKey(task.key) === input.projectKey,
			)
			.map(({ taskKey }) => taskKey);
		if (keys.length)
			ctx.db
				.update(links)
				.set({ openPrUrl: null })
				.where(and(scope, inArray(links.taskKey, keys)))
				.run();
	}
}
