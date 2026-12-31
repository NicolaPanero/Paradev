export * from "./fork-automation-templates";
export * from "./fork-bots";
export * from "./fork-flow-draft";
export * from "./fork-flows";
export * from "./fork-local-time";
export * from "./fork-query-project";
export * from "./fork-schedule";
export * from "./fork-sentry";
export type ForkProviderId = "github" | "bitbucket" | "jira" | "sentry";
/** The services that can also connect with OAuth. */
export type ForkOAuthProviderId = Exclude<ForkProviderId, "sentry">;
export type ForkConnectionMode = "token" | "oauth" | "system";
export interface ForkServiceAvailability {
	connectionId: string;
	provider: ForkProviderId;
	since: number;
	retryAt: number;
	/** The service answers, but no longer accepts the saved login. */
	refused?: boolean;
}

/** What happened when the host tried to change the status of an issue. */
export interface ForkJiraMove {
	outcome:
		| "moved"
		| "kept"
		| "already"
		| "started"
		| "done"
		| "no_transition"
		| "needs_fields"
		| "failed";
	/** The issue's status after the attempt. */
	status?: string;
	detail?: string;
	/** The same request can succeed later. */
	retry?: boolean;
}
export function isForkServiceUnavailable(error: unknown): boolean {
	if (!error || typeof error !== "object") return false;
	const value = error as { code?: string; data?: { code?: string } | null };
	return ["BAD_GATEWAY", "SERVICE_UNAVAILABLE", "TIMEOUT"].includes(
		value.data?.code ?? value.code ?? "",
	);
}
export interface ForkIdentity {
	id: string;
	login: string;
	name: string | null;
	avatarUrl: string | null;
}
export interface ForkConnection {
	id: string;
	provider: ForkProviderId;
	mode: ForkConnectionMode;
	label: string;
	site: string | null;
	identity: ForkIdentity | null;
	enabled: boolean;
	state: "configured" | "connected" | "expired" | "error" | "disconnected";
	source: string | null;
	error: string | null;
	verifiedAt: number | null;
	expiresAt: number | null;
	brokerUrl: string | null;
	isDefault?: boolean;
	/** The agents of this computer can use the account too. */
	agentAccess?: boolean;
	revision?: number;
}
/** If agents can use the account. They always have the login of the `gh` command. */
export const forkOpenToAgents = ({
	agentAccess,
	mode,
}: Pick<ForkConnection, "agentAccess" | "mode">): boolean =>
	agentAccess === true || mode === "system";
export interface ForkRepositoryRef {
	provider: "github" | "bitbucket";
	host: string;
	owner: string;
	name: string;
}
export interface ForkRepository extends ForkRepositoryRef {
	id: string;
	fullName: string;
	url: string;
	cloneUrl: string;
	defaultBranch: string | null;
	connectionId: string;
}
export interface ForkPullRequest {
	repository: ForkRepositoryRef;
	connectionId: string;
	number: number;
	title: string;
	description: string;
	url: string;
	state: "open" | "closed" | "merged";
	author: string;
	sourceBranch: string;
	targetBranch: string;
	headCommit: string;
	targetCommit?: string;
	updatedAt: string;
	sourceRepository?: ForkRepositoryRef;
	mergeMethods?: string[];
	defaultMergeMethod?: string;
	isDraft?: boolean;
	reviewers?: ForkReviewer[];
	/** Build status stored with a workspace link, and when it was read. */
	checksStatus?: "success" | "failure" | "pending" | "none";
	fetchedAt?: number;
}
export interface ForkReviewer {
	name: string;
	avatarUrl: string | null;
	state: "approved" | "changes_requested" | "pending";
}
export interface ForkComment {
	id: string;
	author: string;
	body: string;
	createdAt: string;
	path?: string;
	line?: number;
	side?: "old" | "new";
	parentId?: string;
	resolved?: boolean;
	deleted?: boolean;
}
export interface ForkTask {
	id: string;
	key: string;
	connectionId: string;
	title: string;
	description: string;
	url: string;
	status: { id: string; name: string; category: string };
	priority: string | null;
	priorityId?: string | null;
	assignee: { id: string; name: string } | null;
	labels: string[];
	type?: { name: string; iconUrl: string | null } | null;
	parent?: { key: string; title: string } | null;
	sprint?: string | null;
}
export interface ForkWorklog {
	id: string;
	author: { id: string; name: string };
	mine: boolean;
	started: string;
	timeSpentSeconds: number;
	comment: string;
	created: string;
}
export interface ForkTaskLink {
	connectionId: string;
	taskId: string;
	key: string;
	title: string;
	url: string;
}
export const FORK_PROVIDERS = [
	"github",
	"bitbucket",
	"jira",
	"sentry",
] as const;
export const FORK_PROVIDER_DEFINITIONS = {
	github: {
		name: "GitHub",
		kind: "scm",
		host: "github.com",
		apiBase: "https://api.github.com",
		capabilities: [
			"repositories",
			"pullRequests",
			"reviews",
			"merge",
			"checks",
			"diff",
		],
	},
	bitbucket: {
		name: "Bitbucket",
		kind: "scm",
		host: "bitbucket.org",
		apiBase: "https://api.bitbucket.org/2.0",
		capabilities: [
			"repositories",
			"pullRequests",
			"reviews",
			"merge",
			"checks",
			"diff",
		],
	},
	jira: {
		name: "Jira",
		kind: "tasks",
		host: null,
		apiBase: null,
		capabilities: [
			"tasks",
			"projects",
			"transitions",
			"comments",
			"workspaceLinks",
		],
	},
	sentry: {
		name: "Sentry",
		kind: "errors",
		host: null,
		apiBase: null,
		capabilities: ["projects", "views", "issues", "events"],
	},
} as const satisfies Record<
	ForkProviderId,
	{
		name: string;
		kind: "scm" | "tasks" | "errors";
		host: string | null;
		apiBase: string | null;
		capabilities: readonly string[];
	}
>;
export type { ForkJiraBoardContext, ForkJiraColumn } from "./fork-jira-board";

export const FORK_INTEGRATIONS_VERSION = 16;

export const FORK_JIRA_KEEP = "__keep__";

export interface ForkJiraWorkflow {
	progress: string | null;
	link: string | null;
	automation: string | null;
	review: string | null;
	merge: string | null;
}

export type ForkJiraStart =
	| "inherit"
	| "keep"
	| {
			projectKey: string;
			statusId: string;
			statusName: string;
	  };

export function parseForkRemote(remote: string): ForkRepositoryRef | null {
	const normalized = remote.trim().replace(/^git@([^:]+):/, "ssh://git@$1/");
	let url: URL;
	try {
		url = new URL(normalized);
	} catch {
		return null;
	}
	if (!["https:", "ssh:", "git:"].includes(url.protocol)) return null;
	const hostname = url.hostname.toLowerCase();
	const host =
		url.protocol === "ssh:" && hostname === "ssh.bitbucket.org"
			? "bitbucket.org"
			: hostname;
	const provider =
		host === "github.com"
			? "github"
			: host === "bitbucket.org"
				? "bitbucket"
				: null;
	const parts = url.pathname
		.replace(/^\/+|\/+$/g, "")
		.replace(/\.git$/, "")
		.split("/");
	const [owner, name] = parts;
	if (
		!provider ||
		!owner ||
		!name ||
		parts.length !== 2 ||
		parts.some((p) => p === "." || p === "..")
	)
		return null;
	return { provider, host, owner, name };
}
export function forkRepositoryKey(ref: ForkRepositoryRef): string {
	return [
		ref.provider,
		ref.host.toLowerCase(),
		ref.owner.toLowerCase(),
		ref.name.toLowerCase(),
	].join(":");
}
export function forkTaskBranch(
	key: string,
	title: string,
	issueType?: string,
): string {
	const slug = title
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 40)
		.replace(/-$/, "");
	return `${/^(bug|defect)$/i.test(issueType ?? "") ? "bugfix/" : ""}${key}-${slug || "task"}`;
}
