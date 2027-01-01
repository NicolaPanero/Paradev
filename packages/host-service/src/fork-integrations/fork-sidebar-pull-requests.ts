import type { ForkPullRequest } from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { HostDb } from "../db";
import { forkWorkspacePullRequests } from "../db/fork-schema";
import { workspaces } from "../db/schema";
import type { PullRequestWorkspaceSnapshot } from "../runtime/pull-requests/pull-requests";
import type { HostServiceContext } from "../types";
import { forkScmProjects } from "./fork-projects";
import { forkServices } from "./fork-services";

const REFRESH_MS = 60_000;
const DISCOVER_MS = 5 * 60_000;
const REFUSED_MS = 60 * 60_000;
/** They concern one repository. Any other error concerns the whole account. */
const REPOSITORY_ERRORS = new Set(["BAD_REQUEST", "FORBIDDEN", "NOT_FOUND"]);
const refreshing = new Map<string, Promise<ForkPullRequest | null>>();
const failed = new Map<string, number>();
const discoveries = new WeakMap<HostDb, Map<string, number>>();

function dueForDiscovery(
	ctx: HostServiceContext,
	workspaceIds: string[],
	now: number,
): string[] {
	const last = discoveries.get(ctx.db) ?? new Map<string, number>();
	discoveries.set(ctx.db, last);
	for (const [key, at] of last) if (now - at >= DISCOVER_MS) last.delete(key);
	return workspaceIds.filter((id) => {
		const key = `${ctx.organizationId}:${id}`;
		if (last.has(key)) return false;
		last.set(key, now);
		return true;
	});
}

/**
 * Finds the Bitbucket pull requests of workspace branches and links them: one
 * git read for each project, one search for all the branches of a repository.
 */
export async function forkDiscoverPullRequests(
	ctx: HostServiceContext,
	workspaceIds: string[],
	now = Date.now(),
): Promise<void> {
	const due = dueForDiscovery(ctx, workspaceIds, now);
	if (due.length === 0) return;
	const { api, scm, store } = forkServices(ctx);
	const accounts = store
		.list()
		.filter((c) => c.provider === "bitbucket" && c.enabled);
	if (accounts.length === 0) return;
	const rows = ctx.db
		.select({
			id: workspaces.id,
			projectId: workspaces.projectId,
			branch: workspaces.branch,
			type: workspaces.type,
		})
		.from(workspaces)
		.where(and(inArray(workspaces.id, due), isNull(workspaces.archivedAt)))
		.all()
		.filter((row) => row.projectId && row.branch);
	const projects = await forkScmProjects(
		ctx,
		rows.flatMap((row) => row.projectId ?? []),
	);
	const refused = new Set<string>();
	for (const project of projects) {
		if (project.repository.provider !== "bitbucket") continue;
		const account =
			accounts.find((c) => c.id === project.connectionId) ??
			accounts.find((c) => c.isDefault) ??
			(accounts.length === 1 ? accounts[0] : undefined);
		if (!account || refused.has(account.id)) continue;
		if (
			account.state === "expired" &&
			(now - (account.verifiedAt ?? 0) < REFUSED_MS ||
				(await api.verify(account.id)).state !== "connected")
		) {
			refused.add(account.id);
			continue;
		}
		const own = rows.filter((row) => row.projectId === project.projectId);
		try {
			const found = await scm.forBranches(
				account.id,
				project.repository,
				// A merged pull request of the main folder is an old promotion.
				own.map(({ branch, type }) => ({ branch, merged: type !== "local" })),
			);
			for (const { id, branch } of own) {
				const pullRequest = found.get(branch);
				if (!pullRequest) continue;
				ctx.db
					.insert(forkWorkspacePullRequests)
					.values({ scope: ctx.organizationId, workspaceId: id, pullRequest })
					.onConflictDoNothing()
					.run();
			}
		} catch (error) {
			if (!(error instanceof TRPCError && REPOSITORY_ERRORS.has(error.code)))
				refused.add(account.id);
			console.warn(
				"[fork-sidebar] pull request lookup failed:",
				error instanceof Error ? error.message : error,
			);
		}
	}
}

function reviewDecision(pr: ForkPullRequest) {
	const reviewers = pr.reviewers ?? [];
	if (reviewers.some((r) => r.state === "changes_requested"))
		return "changes_requested" as const;
	if (reviewers.some((r) => r.state === "approved")) return "approved" as const;
	return reviewers.length ? ("pending" as const) : null;
}

/** Returns the new snapshot, or null when the service could not be read. */
export function forkRefreshSidebarPullRequest(
	ctx: HostServiceContext,
	workspaceId: string,
	stored: ForkPullRequest,
	now = Date.now(),
): Promise<ForkPullRequest | null> {
	const key = `${ctx.organizationId}:${workspaceId}:${stored.connectionId}:${stored.number}`;
	const running = refreshing.get(key);
	if (running) return running;
	if (now - (failed.get(key) ?? 0) < REFRESH_MS) return Promise.resolve(null);
	const refresh = readPullRequest(ctx, workspaceId, stored)
		.then((pullRequest) => {
			failed.delete(key);
			return pullRequest;
		})
		.catch((error) => {
			failed.set(key, now);
			console.warn("[fork-sidebar] pull request refresh failed", error);
			return null;
		})
		.finally(() => refreshing.delete(key));
	refreshing.set(key, refresh);
	return refresh;
}

async function readPullRequest(
	ctx: HostServiceContext,
	workspaceId: string,
	stored: ForkPullRequest,
): Promise<ForkPullRequest> {
	const { scm } = forkServices(ctx);
	const pr = await scm.get(
		stored.connectionId,
		stored.repository,
		stored.number,
	);
	const checks =
		pr.state === "open" && pr.repository.provider === "bitbucket"
			? await scm
					.commitChecks(stored.connectionId, stored.repository, pr.headCommit)
					.catch(() => null)
			: null;
	const pullRequest: ForkPullRequest = {
		...pr,
		checksStatus: checks?.status ?? stored.checksStatus ?? "none",
		fetchedAt: Date.now(),
	};
	ctx.db
		.update(forkWorkspacePullRequests)
		.set({ pullRequest })
		.where(
			and(
				eq(forkWorkspacePullRequests.scope, ctx.organizationId),
				eq(forkWorkspacePullRequests.workspaceId, workspaceId),
				eq(forkWorkspacePullRequests.pullRequest, stored),
			),
		)
		.run();
	return pullRequest;
}

/**
 * The sidebar reads pull requests from the GitHub sync. A workspace linked to
 * a Bitbucket pull request gets it from the fork's link instead, refreshed
 * in the background at most once a minute.
 */
export function forkWithBitbucketPullRequests(
	ctx: HostServiceContext,
	snapshots: PullRequestWorkspaceSnapshot[],
): PullRequestWorkspaceSnapshot[] {
	const missing = snapshots
		.filter((s) => !s.pullRequest)
		.map((s) => s.workspaceId);
	if (missing.length === 0) return snapshots;
	const linked = new Map(
		ctx.db
			.select()
			.from(forkWorkspacePullRequests)
			.where(
				and(
					eq(forkWorkspacePullRequests.scope, ctx.organizationId),
					inArray(forkWorkspacePullRequests.workspaceId, missing),
				),
			)
			.all()
			.filter((row) => row.pullRequest.repository.provider === "bitbucket")
			.map((row) => [row.workspaceId, row.pullRequest]),
	);
	void forkDiscoverPullRequests(
		ctx,
		missing.filter((id) => !linked.has(id)),
	).catch((error) =>
		console.warn("[fork-sidebar] pull request lookup failed:", error),
	);
	return snapshots.map((snapshot) => {
		const pr = linked.get(snapshot.workspaceId);
		if (!pr) return snapshot;
		if (pr.state === "open" && Date.now() - (pr.fetchedAt ?? 0) > REFRESH_MS)
			void forkRefreshSidebarPullRequest(ctx, snapshot.workspaceId, pr);
		return {
			...snapshot,
			pullRequest: {
				url: pr.url,
				number: pr.number,
				title: pr.title,
				state: pr.state === "open" && pr.isDraft ? "draft" : pr.state,
				reviewDecision: reviewDecision(pr),
				checksStatus: pr.checksStatus ?? "none",
				checks: [],
				mergedAt: null,
			},
			lastFetchedAt: pr.fetchedAt ? new Date(pr.fetchedAt).toISOString() : null,
		};
	});
}
