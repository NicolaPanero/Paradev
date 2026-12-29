import {
	FORK_SENTRY_MAX_ERRORS,
	type ForkConnection,
	type ForkSentryIssue,
	type ForkSentryProject,
	type ForkSentrySearch,
	type ForkSentryView,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import type { ForkApi } from "./fork-api";
import {
	FORK_SENTRY_REFUSALS,
	forkSentryError,
	forkSentryOrganizationPath,
} from "./fork-sentry-account";
import { forkSentryReport, type SentryEvent } from "./fork-sentry-report";

interface SentryCounts {
	count?: string | number | null;
	userCount?: number | null;
	firstSeen?: string | null;
	lastSeen?: string | null;
}
interface SentryIssue extends SentryCounts {
	id: string;
	shortId: string;
	title: string;
	culprit?: string | null;
	permalink?: string | null;
	level?: string | null;
	status: string;
	substatus?: string | null;
	project: { id: string; slug: string; name: string };
	/** A list counts only its own days at the top level; this is the whole history. */
	lifetime?: SentryCounts | null;
}
interface SentryProject {
	id: string;
	slug: string;
	name: string;
	platform?: string | null;
	environments?: string[];
	hasAccess?: boolean;
}
interface SentryView {
	id: string;
	name: string;
	query: string;
	projects?: number[];
	environments?: string[];
}

const PAGE_SIZE = 100;
const ALL_PROJECTS = "-1";

function nextCursor(link: string | null): string | null {
	const next = link
		?.split(/,\s*(?=<)/)
		.find((part) => /rel="next"/.test(part) && /results="true"/.test(part));
	return next?.match(/cursor="([^"]+)"/)?.[1] ?? null;
}

export class ForkSentryProvider {
	constructor(readonly api: ForkApi) {}

	assert(id: string): ForkConnection {
		const connection = this.api.connection(id);
		if (connection.provider !== "sentry")
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: "Select a Sentry connection",
			});
		return connection;
	}

	private async read<T>(
		id: string,
		path: string,
		onHeaders?: (headers: Headers) => void,
	): Promise<T> {
		const organization = forkSentryOrganizationPath(this.assert(id));
		try {
			return await this.api.request<T>(
				id,
				`${organization}${path}`,
				"GET",
				undefined,
				onHeaders,
			);
		} catch (error) {
			throw forkSentryError(error, FORK_SENTRY_REFUSALS);
		}
	}

	private async pages<T>(
		id: string,
		path: string,
		query: [string, string][],
		limit: number,
	): Promise<T[]> {
		const rows: T[] = [];
		let cursor: string | null = null;
		do {
			const params = new URLSearchParams(query);
			if (cursor) params.set("cursor", cursor);
			let link: string | null = null;
			const page = await this.read<T[]>(id, `${path}?${params}`, (headers) => {
				link = headers.get("link");
			});
			rows.push(...page);
			cursor = page.length ? nextCursor(link) : null;
		} while (cursor && rows.length < limit);
		return rows.slice(0, limit);
	}

	private toIssue(id: string, issue: SentryIssue): ForkSentryIssue {
		const connection = this.assert(id);
		const seen = issue.lifetime ?? issue;
		return {
			id: issue.id,
			shortId: issue.shortId,
			title: issue.title,
			culprit: issue.culprit ?? "",
			url:
				issue.permalink ??
				`${connection.site}${forkSentryOrganizationPath(connection)}/issues/${issue.id}/`,
			level: issue.level ?? "error",
			count: Number(seen.count ?? issue.count ?? 0),
			userCount: seen.userCount ?? issue.userCount ?? 0,
			firstSeen: seen.firstSeen ?? issue.firstSeen ?? "",
			lastSeen: seen.lastSeen ?? issue.lastSeen ?? "",
			status: issue.status,
			substatus: issue.substatus ?? null,
			project: {
				id: issue.project.id,
				slug: issue.project.slug,
				name: issue.project.name,
			},
		};
	}

	/** Sentry lists every project of the organization, also those it refuses to read. */
	async projects(id: string): Promise<ForkSentryProject[]> {
		const projects = await this.pages<SentryProject>(
			id,
			"/projects/",
			[["per_page", String(PAGE_SIZE)]],
			2000,
		);
		return projects
			.filter((project) => project.hasAccess !== false)
			.map((project) => ({
				id: project.id,
				slug: project.slug,
				name: project.name,
				platform: project.platform ?? null,
				environments: project.environments ?? [],
			}));
	}

	private async viewsBy(id: string, createdBy: "me" | "others") {
		try {
			return await this.pages<SentryView>(
				id,
				"/group-search-views/",
				[
					["createdBy", createdBy],
					["per_page", String(PAGE_SIZE)],
				],
				500,
			);
		} catch (error) {
			if (
				error instanceof TRPCError &&
				["NOT_FOUND", "FORBIDDEN", "BAD_REQUEST"].includes(error.code)
			)
				return [];
			throw error;
		}
	}

	/** The searches saved in Sentry, without those limited to unreadable projects. */
	async views(id: string): Promise<ForkSentryView[]> {
		const [mine, others] = await Promise.all([
			this.viewsBy(id, "me"),
			this.viewsBy(id, "others"),
		]);
		if (mine.length + others.length === 0) return [];
		const slugs = new Map(
			(await this.projects(id)).map((project) => [project.id, project.slug]),
		);
		const toViews = (views: SentryView[], isMine: boolean) =>
			views
				.flatMap((view) => {
					const chosen = (view.projects ?? [])
						.map(String)
						.filter((project) => project !== ALL_PROJECTS);
					const projects = chosen.flatMap(
						(project) => slugs.get(project) ?? [],
					);
					if (chosen.length && !projects.length) return [];
					return {
						id: view.id,
						name: view.name,
						query: view.query.trim() || "is:unresolved",
						projects,
						environments: view.environments ?? [],
						mine: isMine,
					};
				})
				.sort((a, b) => a.name.localeCompare(b.name));
		return [...toViews(mine, true), ...toViews(others, false)];
	}

	async search(
		id: string,
		search: ForkSentrySearch,
		limit = FORK_SENTRY_MAX_ERRORS,
	): Promise<ForkSentryIssue[]> {
		const projects = search.projects.length ? search.projects : [ALL_PROJECTS];
		try {
			const issues = await this.pages<SentryIssue>(
				id,
				"/issues/",
				[
					["query", search.query],
					["sort", "new"],
					["statsPeriod", "14d"],
					["limit", String(Math.min(limit, PAGE_SIZE))],
					...projects.map((slug): [string, string] => ["project", slug]),
					...search.environments.map((name): [string, string] => [
						"environment",
						name,
					]),
				],
				limit,
			);
			return issues.map((issue) => this.toIssue(id, issue));
		} catch (error) {
			throw forkSentryError(error, {
				...(search.projects.length
					? {
							FORBIDDEN:
								"This account cannot read one of the chosen Sentry projects",
						}
					: {}),
				NOT_FOUND: "Sentry no longer has one of the chosen environments",
			});
		}
	}

	async issue(id: string, reference: string): Promise<ForkSentryIssue> {
		const text = reference.trim();
		const key = text.match(/\/issues\/([^/?#]+)/)?.[1] ?? text;
		if (!/^[\w-]{1,200}$/.test(key))
			throw new TRPCError({
				code: "BAD_REQUEST",
				message:
					"Write the ID of a Sentry error, for example APP-1A, or its address",
			});
		try {
			return this.toIssue(id, await this.read(id, `/issues/${key}/`));
		} catch (error) {
			throw forkSentryError(error, {
				NOT_FOUND:
					"This error is not in Sentry, or this account cannot read it",
			});
		}
	}

	async report(id: string, issueId: string): Promise<string> {
		try {
			return forkSentryReport(
				await this.read<SentryEvent>(
					id,
					`/issues/${encodeURIComponent(issueId)}/events/latest/`,
				),
			);
		} catch (error) {
			throw forkSentryError(error, {
				NOT_FOUND: "Sentry has no event left for this error",
			});
		}
	}
}
