import {
	FORK_JIRA_KEEP,
	type ForkRepositoryRef,
	forkRepositoryKey,
} from "@superset/shared/fork-integrations";
import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import {
	forkWorkspacePullRequests as forkPr,
	forkExternalTaskLinks as links,
	forkJiraStatusMappings as mappings,
} from "../db/fork-schema";
import { pullRequests, workspaces } from "../db/schema";
import type { HostServiceContext } from "../types";
import { notTombstoned } from "../workspaces/archive-state";
import { forkGithubConnectionId } from "./fork-github-pull-requests";
import { forkJiraProjectKey } from "./fork-jira-status-mapping";
import { forkAdvanceTask } from "./fork-jira-workflow";
import { forkServices } from "./fork-services";
import { forkRefreshSidebarPullRequest } from "./fork-sidebar-pull-requests";

const OPEN_STATES = new Set(["open", "draft", "queued"]);
const REFRESH_MS = 60_000;
const ARCHIVED_REFRESH_MS = 5 * 60_000;
const moving = new Set<string>();
const archivedReads = new Map<string, number>();

export function forkObserveMerge(
	openUrl: string | null,
	pr: { url: string; state: string } | null,
) {
	const next = pr && OPEN_STATES.has(pr.state) ? pr.url : null;
	return {
		next,
		merged: !!openUrl && pr?.url === openUrl && pr.state === "merged",
	};
}

/** The GitHub sync skips archived workspaces, so their pull request is read here. */
async function readArchived(
	ctx: HostServiceContext,
	projectId: string | null,
	pr: typeof pullRequests.$inferSelect,
): Promise<{ url: string; state: string }> {
	const key = `${ctx.organizationId}:${pr.id}`;
	if (Date.now() - (archivedReads.get(key) ?? 0) < ARCHIVED_REFRESH_MS)
		return pr;
	archivedReads.set(key, Date.now());
	try {
		const current = await forkServices(ctx).scm.get(
			forkGithubConnectionId(ctx, projectId),
			{
				provider: "github",
				host: "github.com",
				owner: pr.repoOwner,
				name: pr.repoName,
			},
			pr.prNumber,
		);
		return { url: pr.url, state: current.state };
	} catch (error) {
		console.warn("[fork-jira] could not read an archived pull request", error);
		return pr;
	}
}

/**
 * Moves linked issues when their pull request is merged. `mergedUrl` names a
 * pull request that was just merged from the app.
 */
export async function forkCheckJiraMerges(
	ctx: HostServiceContext,
	onlyWorkspace?: string,
	mergedUrl?: string,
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
			native: pullRequests,
			projectId: workspaces.projectId,
			archivedAt: workspaces.archivedAt,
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
				or(notTombstoned, isNotNull(links.openPrUrl)),
				onlyWorkspace ? eq(links.workspaceId, onlyWorkspace) : undefined,
			),
		)
		.all();
	await Promise.all(
		rows.map(async ({ link, pr, native, projectId, archivedAt }) => {
			const { workspaceId, taskKey, task } = link;
			if (
				!enabled.some(
					(row) =>
						row.connectionId === task.connectionId &&
						row.projectKey === forkJiraProjectKey(task.key),
				)
			)
				return;
			const save = (openPrUrl: string | null) =>
				ctx.db
					.update(links)
					.set({ openPrUrl })
					.where(
						and(
							eq(links.scope, ctx.organizationId),
							eq(links.workspaceId, workspaceId),
							eq(links.taskKey, taskKey),
							link.openPrUrl
								? eq(links.openPrUrl, link.openPrUrl)
								: isNull(links.openPrUrl),
						),
					)
					.run();
			let current: { url: string; state: string } | null = pr;
			if (mergedUrl) current = { url: mergedUrl, state: "merged" };
			else if (native && pr?.repository.provider !== "bitbucket")
				current =
					archivedAt && OPEN_STATES.has(native.state)
						? await readArchived(ctx, projectId, native)
						: native;
			else if (
				pr?.state === "open" &&
				!onlyWorkspace &&
				Date.now() - (pr.fetchedAt ?? 0) >
					(archivedAt ? ARCHIVED_REFRESH_MS : REFRESH_MS)
			)
				void forkRefreshSidebarPullRequest(ctx, workspaceId, pr);
			const { next, merged } = forkObserveMerge(
				mergedUrl ?? link.openPrUrl,
				current,
			);
			if (!merged) {
				if (next !== link.openPrUrl) save(next);
				return;
			}
			const key = `${ctx.organizationId}:${taskKey}`;
			if (moving.has(key)) return;
			moving.add(key);
			try {
				const move = await forkAdvanceTask(ctx, task, "merge");
				save(move.retry ? (current?.url ?? null) : null);
			} finally {
				moving.delete(key);
			}
		}),
	);
}

/** After a merge from the app, moves the issues without waiting for a check. */
export async function forkFollowAppMerge(
	ctx: HostServiceContext,
	input: {
		connectionId: string;
		repository: ForkRepositoryRef;
		number: number;
	},
): Promise<void> {
	try {
		const { connectionId, repository, number } = input;
		const merged = await forkServices(ctx).scm.get(
			connectionId,
			repository,
			number,
		);
		if (merged.state !== "merged") return;
		const key = forkRepositoryKey(repository);
		const linked = ctx.db
			.select()
			.from(forkPr)
			.where(eq(forkPr.scope, ctx.organizationId))
			.all()
			.filter(
				({ pullRequest }) =>
					pullRequest.number === number &&
					forkRepositoryKey(pullRequest.repository) === key,
			)
			.map((row) => row.workspaceId);
		const synced =
			repository.provider === "github"
				? ctx.db
						.select({
							id: workspaces.id,
							owner: pullRequests.repoOwner,
							name: pullRequests.repoName,
						})
						.from(workspaces)
						.innerJoin(
							pullRequests,
							eq(pullRequests.id, workspaces.pullRequestId),
						)
						.where(
							and(
								eq(pullRequests.repoProvider, "github"),
								eq(pullRequests.prNumber, number),
							),
						)
						.all()
						.filter(
							({ owner, name }) =>
								forkRepositoryKey({ ...repository, owner, name }) === key,
						)
						.map((row) => row.id)
				: [];
		for (const workspaceId of linked)
			ctx.db
				.update(forkPr)
				.set({ pullRequest: { ...merged, fetchedAt: Date.now() } })
				.where(
					and(
						eq(forkPr.scope, ctx.organizationId),
						eq(forkPr.workspaceId, workspaceId),
					),
				)
				.run();
		for (const workspaceId of new Set([...linked, ...synced]))
			await forkCheckJiraMerges(ctx, workspaceId, merged.url);
	} catch (error) {
		console.warn("[fork-jira] could not follow the merge", error);
	}
}
