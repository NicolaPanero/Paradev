import { FORK_JIRA_KEEP } from "@superset/shared/fork-integrations";
import { and, eq } from "drizzle-orm";
import {
	forkWorkspacePullRequests as forkPr,
	forkExternalTaskLinks as links,
	forkJiraStatusMappings as mappings,
} from "../db/fork-schema";
import { pullRequests, workspaces } from "../db/schema";
import type { HostServiceContext } from "../types";
import { notTombstoned } from "../workspaces/archive-state";
import { forkJiraProjectKey } from "./fork-jira-status-mapping";
import { forkAdvanceTask } from "./fork-jira-workflow";
import { forkRefreshSidebarPullRequest } from "./fork-sidebar-pull-requests";

export function forkObserveMerge(
	openUrl: string | null,
	pr: { url: string; state: string } | null,
) {
	const next =
		pr && (pr.state === "open" || pr.state === "draft") ? pr.url : null;
	return {
		next,
		merged: !!openUrl && pr?.url === openUrl && pr.state === "merged",
	};
}

export async function forkCheckJiraMerges(
	ctx: HostServiceContext,
	onlyWorkspace?: string,
) {
	const enabled = ctx.db
		.select()
		.from(mappings)
		.where(eq(mappings.scope, ctx.organizationId))
		.all()
		.filter((row) => row.events && row.events.merge !== FORK_JIRA_KEEP);
	if (!enabled.length) return;
	const rows = ctx.db
		.select({
			link: links,
			pr: forkPr.pullRequest,
			url: pullRequests.url,
			state: pullRequests.state,
		})
		.from(links)
		.innerJoin(workspaces, eq(workspaces.id, links.workspaceId))
		.leftJoin(
			forkPr,
			and(
				eq(forkPr.scope, links.scope),
				eq(forkPr.workspaceId, links.workspaceId),
			),
		)
		.leftJoin(pullRequests, eq(pullRequests.id, workspaces.pullRequestId))
		.where(
			and(
				eq(links.scope, ctx.organizationId),
				notTombstoned,
				onlyWorkspace ? eq(links.workspaceId, onlyWorkspace) : undefined,
			),
		)
		.all();
	const moves: Promise<void>[] = [];
	for (const { link, pr, url, state } of rows) {
		const { workspaceId, taskKey, task, openPrUrl } = link;
		if (
			!enabled.some(
				(row) =>
					row.connectionId === task.connectionId &&
					row.projectKey === forkJiraProjectKey(task.key),
			)
		)
			continue;
		const native = url && state ? { url, state } : null;
		const current =
			pr?.repository.provider === "bitbucket" ? pr : (native ?? pr);
		if (
			pr &&
			current === pr &&
			pr.state === "open" &&
			!onlyWorkspace &&
			Date.now() - (pr.fetchedAt ?? 0) > 60000
		)
			void forkRefreshSidebarPullRequest(ctx, workspaceId, pr);
		const { next, merged } = forkObserveMerge(openPrUrl, current);
		if (next === openPrUrl) continue;
		ctx.db
			.update(links)
			.set({ openPrUrl: next })
			.where(
				and(
					eq(links.scope, ctx.organizationId),
					eq(links.workspaceId, workspaceId),
					eq(links.taskKey, taskKey),
				),
			)
			.run();
		if (merged) moves.push(forkAdvanceTask(ctx, task, "merge"));
	}
	await Promise.all(moves);
}
