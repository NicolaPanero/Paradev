import {
	type ForkRepositoryRef,
	forkRepositoryKey,
} from "@superset/shared/fork-integrations";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { forkAutomationSeen, forkIntegrationBindings } from "../db/fork-schema";
import { pullRequests, workspaces } from "../db/schema";
import { parseChecksJson } from "../runtime/pull-requests/utils/pull-request-mappers";
import type { HostServiceContext } from "../types";
import { SYSTEM_GITHUB } from "./fork-api";
import type {
	ForkAutomationEvent,
	ForkAutomationItem,
	ForkAutomationRule,
} from "./fork-automation-sources";
import { forkServices } from "./fork-services";

/** The account that reads a project's GitHub pull requests. */
export function forkGithubConnectionId(
	ctx: HostServiceContext,
	projectId: string | null,
): string {
	const binding = projectId
		? ctx.db
				.select()
				.from(forkIntegrationBindings)
				.where(
					and(
						eq(forkIntegrationBindings.scope, ctx.organizationId),
						eq(forkIntegrationBindings.projectId, projectId),
					),
				)
				.get()
		: undefined;
	if (binding?.repository.provider === "github") return binding.connectionId;
	const accounts = forkServices(ctx)
		.store.list()
		.filter((c) => c.provider === "github" && c.enabled);
	const managed = accounts.filter((c) => c.mode !== "system");
	return (
		accounts.find((c) => c.isDefault)?.id ??
		(managed.length === 1 ? managed[0]?.id : undefined) ??
		SYSTEM_GITHUB
	);
}

export interface ForkGithubPullRequest {
	workspaceId: string;
	repository: ForkRepositoryRef;
	number: number;
	title: string;
	url: string;
	headCommit: string;
	failedChecks: { name: string; url: string | null }[];
	/** When the host first saw the pull request. */
	foundAt: number;
}

/** Open pull requests that the GitHub sync found for a project's workspaces. */
export function forkGithubPullRequests(
	ctx: HostServiceContext,
	projectId: string,
): ForkGithubPullRequest[] {
	return ctx.db
		.select({ workspaceId: workspaces.id, pr: pullRequests })
		.from(workspaces)
		.innerJoin(pullRequests, eq(pullRequests.id, workspaces.pullRequestId))
		.where(
			and(
				eq(workspaces.projectId, projectId),
				isNull(workspaces.archivedAt),
				eq(pullRequests.repoProvider, "github"),
				inArray(pullRequests.state, ["open", "draft", "queued"]),
			),
		)
		.all()
		.map(({ workspaceId, pr }) => ({
			workspaceId,
			repository: {
				provider: "github",
				host: "github.com",
				owner: pr.repoOwner,
				name: pr.repoName,
			},
			number: pr.prNumber,
			title: pr.title,
			url: pr.url,
			headCommit: pr.headSha,
			failedChecks: parseChecksJson(pr.checksJson)
				.filter((check) => check.status === "failure")
				.map(({ name, url }) => ({ name, url })),
			foundAt: pr.createdAt,
		}));
}

/**
 * GitHub pull requests joined these rules after some rules were already on.
 * What such a rule finds on a pull request it never looked at, and that the host
 * knew before the last check, is old: it is recorded and starts nothing.
 */
export function forkFirstLook(
	ctx: Pick<HostServiceContext, "db">,
	rule: ForkAutomationRule,
	target: string,
	foundAt: number,
): { known: string[]; old: boolean } {
	const key = `${target}:watched`;
	const watched = ctx.db
		.select({ key: forkAutomationSeen.itemKey })
		.from(forkAutomationSeen)
		.where(
			and(
				eq(forkAutomationSeen.ruleId, rule.id),
				eq(forkAutomationSeen.itemKey, key),
			),
		)
		.get();
	return watched
		? { known: [], old: false }
		: {
				known: [key],
				old: rule.initialized && foundAt < (rule.checkedAt ?? 0),
			};
}

export function forkGithubTarget(
	pr: Pick<ForkGithubPullRequest, "repository" | "number">,
): string {
	return `${forkRepositoryKey(pr.repository)}#${pr.number}`;
}

export function forkGithubEvent(
	pr: Pick<
		ForkGithubPullRequest,
		"workspaceId" | "repository" | "number" | "title" | "url"
	>,
	kind: string,
	context: string,
	items: ForkAutomationItem[],
	look: { known: string[]; old: boolean },
): ForkAutomationEvent {
	return {
		key: `${forkGithubTarget(pr)}:${kind}`,
		target: forkGithubTarget(pr),
		title: `#${pr.number} ${pr.title}`,
		url: pr.url,
		workspaceId: pr.workspaceId,
		occurredAt: null,
		context,
		items: look.old ? [] : items,
		known: [...look.known, ...(look.old ? items.map((item) => item.key) : [])],
	};
}

interface GithubComment {
	id: number;
	user: { login: string } | null;
	body: string | null;
	path?: string;
	line?: number | null;
}
const PAGE_LIMIT = 5;
const CACHE_LIMIT = 200;
/** GitHub dates have no milliseconds: a comment can follow in the same second. */
const SETTLE_MS = 5_000;
const logins = new Map<string, string>();
const commentItems = new Map<
	string,
	{ updatedAt: string; items: ForkAutomationItem[] }
>();

/**
 * Conversation comments, comments on lines and review summaries by other people.
 * They are read again only after the pull request changes.
 */
export async function forkGithubComments(
	ctx: HostServiceContext,
	connectionId: string,
	pr: Pick<ForkGithubPullRequest, "repository" | "number">,
): Promise<ForkAutomationItem[]> {
	const { api, scm, store } = forkServices(ctx);
	const target = forkGithubTarget(pr);
	const current = await scm.get(connectionId, pr.repository, pr.number);
	if (current.state !== "open") return [];
	const cacheKey = `${ctx.organizationId}:${connectionId}:${target}`;
	const cached = commentItems.get(cacheKey);
	if (cached?.updatedAt === current.updatedAt) return cached.items;

	const loginKey = `${ctx.organizationId}:${connectionId}`;
	const me =
		store.get(connectionId)?.connection.identity?.login ??
		logins.get(loginKey) ??
		(await api.request<{ login: string }>(connectionId, "/user")).login;
	logins.set(loginKey, me);

	const root = `/repos/${encodeURIComponent(pr.repository.owner)}/${encodeURIComponent(pr.repository.name)}`;
	const read = async (path: string) => {
		const rows: GithubComment[] = [];
		for (let page = 1; page <= PAGE_LIMIT; page++) {
			const next = await api.request<GithubComment[]>(
				connectionId,
				`${root}${path}?per_page=100&page=${page}`,
			);
			rows.push(...next);
			if (next.length < 100) break;
		}
		return rows;
	};
	const items: ForkAutomationItem[] = [];
	for (const [kind, path] of [
		["comment", `/issues/${pr.number}/comments`],
		["review-comment", `/pulls/${pr.number}/comments`],
		["review", `/pulls/${pr.number}/reviews`],
	] as const)
		for (const row of await read(path)) {
			if (!row.body?.trim() || row.user?.login === me) continue;
			const place = row.path
				? ` on ${row.path}${row.line ? `:${row.line}` : ""}`
				: "";
			items.push({
				key: `${target}:${kind}:${row.id}`,
				text: `${row.user?.login ?? "ghost"}${place}:\n${row.body}`,
			});
		}
	if (Date.now() - Date.parse(current.updatedAt) > SETTLE_MS) {
		if (commentItems.size >= CACHE_LIMIT) {
			const oldest = commentItems.keys().next().value;
			if (oldest) commentItems.delete(oldest);
		}
		commentItems.set(cacheKey, { updatedAt: current.updatedAt, items });
	}
	return items;
}
