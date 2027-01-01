import {
	FORK_JIRA_KEEP,
	type ForkJiraMove,
	type ForkJiraStart,
	type ForkJiraWorkflow,
	type ForkTaskLink,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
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

const FINAL_ERRORS = new Set(["BAD_REQUEST", "FORBIDDEN", "NOT_FOUND"]);

export async function forkAdvanceTask(
	ctx: HostServiceContext,
	task: ForkTaskLink,
	event: keyof ForkJiraWorkflow,
	start: ForkJiraStart = "inherit",
): Promise<ForkJiraMove> {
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
			return { outcome: "kept" };
		const target = event === "review" || event === "merge" ? event : "progress";
		return await jira.move(
			task.connectionId,
			task.key,
			target,
			{ progressStatusId: destination, reviewStatusId: destination },
			event === "automation",
		);
	} catch (error) {
		console.warn("[fork-jira] could not move", task.key, error);
		return {
			outcome: "failed",
			detail: error instanceof Error ? error.message : String(error),
			retry: !(error instanceof TRPCError && FINAL_ERRORS.has(error.code)),
		};
	}
}
export async function forkAdvanceLinkedTasks(
	ctx: HostServiceContext,
	workspaceId: string,
	event: "progress" | "review",
	mayMove: (task: ForkTaskLink) => boolean = () => true,
): Promise<void> {
	await Promise.all(
		forkLinkedTasks(ctx, workspaceId)
			.filter(mayMove)
			.map((task) => forkAdvanceTask(ctx, task, event)),
	);
}
