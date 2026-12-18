import {
	FORK_JIRA_KEEP,
	type ForkJiraStart,
	type ForkJiraWorkflow,
	type ForkTaskLink,
} from "@superset/shared/fork-integrations";
import { and, eq } from "drizzle-orm";
import { forkExternalTaskLinks } from "../db/fork-schema";
import type { HostServiceContext } from "../types";
import {
	forkAutomationStatus,
	forkJiraProjectKey,
	forkJiraWorkflow,
} from "./fork-jira-status-mapping";
import { forkServices } from "./fork-services";

export function forkLinkTask(
	ctx: HostServiceContext,
	workspaceId: string,
	link: ForkTaskLink,
): void {
	ctx.db
		.insert(forkExternalTaskLinks)
		.values({
			scope: ctx.organizationId,
			workspaceId,
			taskKey: `${link.connectionId}:${link.taskId}`,
			task: link,
		})
		.onConflictDoUpdate({
			target: [
				forkExternalTaskLinks.scope,
				forkExternalTaskLinks.workspaceId,
				forkExternalTaskLinks.taskKey,
			],
			set: { task: link },
		})
		.run();
}

export function forkLinkedTasks(
	ctx: HostServiceContext,
	workspaceId: string,
): ForkTaskLink[] {
	return ctx.db
		.select()
		.from(forkExternalTaskLinks)
		.where(
			and(
				eq(forkExternalTaskLinks.scope, ctx.organizationId),
				eq(forkExternalTaskLinks.workspaceId, workspaceId),
			),
		)
		.all()
		.map((row) => row.task);
}

/** "APP-12: title" for a workspace linked to issues, unless a key is there. */
export function forkPullRequestTitle(
	ctx: HostServiceContext,
	workspaceId: string,
	title: string,
): string {
	const keys = forkLinkedTasks(ctx, workspaceId).map((task) => task.key);
	const [first] = keys;
	if (!first || keys.some((key) => title.includes(key))) return title;
	return `${first}: ${title}`;
}

export async function forkAdvanceTask(
	ctx: HostServiceContext,
	task: ForkTaskLink,
	event: keyof ForkJiraWorkflow,
	start: ForkJiraStart = "inherit",
) {
	const { jira, store } = forkServices(ctx);
	try {
		const destination =
			event === "automation"
				? forkAutomationStatus(ctx, task.connectionId, task.key, start)
				: forkJiraWorkflow(
						ctx,
						task.connectionId,
						forkJiraProjectKey(task.key),
					)[event];
		if (
			destination === FORK_JIRA_KEEP ||
			!store.get(task.connectionId)?.connection.enabled
		)
			return;
		const target = event === "review" || event === "merge" ? event : "progress";
		await jira.advance(task.connectionId, task.key, target, {
			progressStatusId: destination,
			reviewStatusId: destination,
		});
	} catch (error) {
		console.warn("[fork-jira] could not move", task.key, error);
	}
}
export async function forkAdvanceLinkedTasks(
	ctx: HostServiceContext,
	workspaceId: string,
	event: "progress" | "review",
): Promise<void> {
	await Promise.all(
		forkLinkedTasks(ctx, workspaceId).map((task) =>
			forkAdvanceTask(ctx, task, event),
		),
	);
}
