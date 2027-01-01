import {
	FORK_PROVIDER_DEFINITIONS,
	type ForkComment,
	type ForkPullRequest,
	forkRepositoryKey,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import type { HostServiceContext } from "../types";
import { forkAccountsForAgents } from "./fork-agent-access";
import { forkWorkspaceRepository } from "./fork-projects";
import { forkServices } from "./fork-services";
import { forkCreateWorkspacePullRequest } from "./fork-workspace-pull-request";

const MAX_COMMENTS = 500;
const MAX_DIFF = 400_000;

interface Place {
	workspaceId: string;
	/** Left out for the pull request of the workspace. */
	number?: number;
}

function fail(
	code: "BAD_REQUEST" | "NOT_FOUND" | "FORBIDDEN" | "PRECONDITION_FAILED",
	message: string,
): never {
	throw new TRPCError({ code, message });
}

/** The repository of a workspace, only through an account open to agents. */
async function open(ctx: HostServiceContext, workspaceId: string) {
	const { workspace, repository, connectionId, linked } =
		await forkWorkspaceRepository(ctx, workspaceId);
	if (!workspace) fail("NOT_FOUND", "Workspace not found");
	if (!repository)
		fail(
			"PRECONDITION_FAILED",
			"The project of this workspace is not on GitHub or Bitbucket",
		);
	const accounts = forkAccountsForAgents(ctx, repository.provider);
	if (!accounts.some((account) => account.id === connectionId))
		fail(
			"FORBIDDEN",
			`Agents cannot use the ${FORK_PROVIDER_DEFINITIONS[repository.provider].name} account of this project. The user can turn it on in Settings > Fork Settings > Connections.`,
		);
	return {
		scm: forkServices(ctx).scm,
		id: connectionId as string,
		repository,
		branch: workspace.branch,
		linked:
			linked &&
			forkRepositoryKey(linked.repository) === forkRepositoryKey(repository)
				? linked
				: null,
	};
}
type Opened = Awaited<ReturnType<typeof open>>;

async function numberOf(
	{ scm, id, repository, branch, linked }: Opened,
	number: number | undefined,
): Promise<number> {
	if (number) return number;
	const found = branch ? await scm.forBranch(id, repository, branch) : null;
	return (
		found?.number ??
		linked?.number ??
		fail("NOT_FOUND", "This workspace has no pull request yet")
	);
}

const view = (pr: ForkPullRequest) => ({
	number: pr.number,
	title: pr.title,
	state: pr.isDraft ? "draft" : pr.state,
	author: pr.author,
	url: pr.url,
	from: pr.sourceBranch,
	into: pr.targetBranch,
	updatedAt: pr.updatedAt,
});

export async function forkAgentPullRequests(
	ctx: HostServiceContext,
	input: { workspaceId: string; state: "open" | "closed" | "all" },
) {
	const { scm, id, repository } = await open(ctx, input.workspaceId);
	const { items, nextCursor } = await scm.list(id, repository, input.state);
	return { pullRequests: items.map(view), more: !!nextCursor };
}

export async function forkAgentPullRequest(
	ctx: HostServiceContext,
	place: Place,
) {
	const opened = await open(ctx, place.workspaceId);
	const { scm, id, repository } = opened;
	const number = await numberOf(opened, place.number);
	const [pr, checks] = await Promise.all([
		scm.get(id, repository, number),
		scm.checks(id, repository, number),
	]);
	return {
		...view(pr),
		description: pr.description,
		reviewers: (pr.reviewers ?? []).map(({ name, state }) => ({ name, state })),
		checks: checks.map(({ name, state, url }) => ({ name, state, url })),
	};
}

export async function forkAgentPullRequestComments(
	ctx: HostServiceContext,
	place: Place,
) {
	const opened = await open(ctx, place.workspaceId);
	const { scm, id, repository } = opened;
	const number = await numberOf(opened, place.number);
	const comments: ForkComment[] = [];
	let cursor: string | undefined;
	do {
		const page = await scm.comments(id, repository, number, cursor);
		comments.push(...page.items);
		cursor = page.nextCursor ?? undefined;
	} while (cursor && comments.length < MAX_COMMENTS);
	return {
		number,
		comments: comments.filter((comment) => !comment.deleted),
		more: !!cursor,
	};
}

export async function forkAgentPullRequestDiff(
	ctx: HostServiceContext,
	place: Place,
) {
	const opened = await open(ctx, place.workspaceId);
	const { scm, id, repository } = opened;
	const number = await numberOf(opened, place.number);
	const diff = await scm.diff(id, repository, number);
	return {
		number,
		diff: diff.slice(0, MAX_DIFF),
		more: diff.length > MAX_DIFF,
	};
}

export async function forkAgentOpenPullRequest(
	ctx: HostServiceContext,
	input: {
		workspaceId: string;
		title: string;
		description: string;
		target?: string;
		draft?: boolean;
	},
) {
	const { scm, id, repository, branch } = await open(ctx, input.workspaceId);
	const target = input.target ?? (await scm.defaultBranch(id, repository));
	if (!target) fail("BAD_REQUEST", "Say into which branch it goes");
	const isOpen =
		!!branch && !!(await scm.forBranch(id, repository, branch, target));
	const pr = await forkCreateWorkspacePullRequest(ctx, {
		...input,
		connectionId: id,
		repository,
		target,
		byAgent: true,
	});
	return { ...view(pr), created: !isOpen };
}

/** What an agent may write. A person merges, closes and approves in the app. */
export type ForkAgentReviewAction =
	| { action: "comment"; body: string; path?: string; line?: number }
	| { action: "reply"; body: string; commentId: string }
	| { action: "resolve" | "unresolve"; commentId: string };

export async function forkAgentReview(
	ctx: HostServiceContext,
	place: Place,
	input: ForkAgentReviewAction,
) {
	const opened = await open(ctx, place.workspaceId);
	const { scm, id, repository } = opened;
	const number = await numberOf(opened, place.number);
	const isThread = input.action !== "comment" || !!input.path;
	if (repository.provider === "github" && isThread)
		fail("BAD_REQUEST", "Use the gh command for a review thread on GitHub");
	if (input.action === "comment" && !input.path !== !input.line)
		fail("BAD_REQUEST", "A comment on the code needs a file and a line");
	await scm.action(id, repository, number, input.action, input);
	return { number, action: input.action };
}

export async function forkAgentEditPullRequest(
	ctx: HostServiceContext,
	place: Place,
	changes: { title?: string; description?: string; draft?: boolean },
) {
	const opened = await open(ctx, place.workspaceId);
	const { scm, id, repository } = opened;
	const number = await numberOf(opened, place.number);
	const { title, description, draft } = changes;
	if (title === undefined && description === undefined && draft === undefined)
		fail("BAD_REQUEST", "Pass a new title, description or draft state");
	if (draft !== undefined && repository.provider === "github")
		fail("BAD_REQUEST", "Use gh pr ready to change a draft on GitHub");
	if (title !== undefined || description !== undefined) {
		const current = await scm.get(id, repository, number);
		await scm.action(id, repository, number, "edit", {
			title: title ?? current.title,
			body: description ?? current.description,
		});
	}
	if (draft !== undefined)
		await scm.action(id, repository, number, "set-draft", { draft });
	return view(await scm.get(id, repository, number));
}
