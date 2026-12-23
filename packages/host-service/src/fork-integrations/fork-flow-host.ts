import type { ForkTaskLink } from "@superset/shared/fork-integrations";
import type { HostServiceContext } from "../types";
import { getLocalWorkspace } from "../workspaces/local-workspace-store";
import { forkInterruptFlowChat, forkReadFlowChat } from "./fork-flow-chat";
import { createForkFlows, type ForkFlows } from "./fork-flow-driver";
import {
	forkGitBranchPoint,
	forkGitChanges,
	forkGitDirty,
	forkGitHead,
	forkGitTargetBranch,
	forkRunFlowCheck,
} from "./fork-flow-git";
import { forkFlowOfTicket } from "./fork-flow-runs";
import type { ForkFlow } from "./fork-flow-steps";
import { forkGithubConnectionId } from "./fork-github-pull-requests";
import { forkCreateTicket, forkFindTicket } from "./fork-jira-create";
import { forkFollowAppMerge } from "./fork-jira-merge";
import { forkScmProjects } from "./fork-projects";
import { forkServices } from "./fork-services";
import { forkCreateWorkspacePullRequest } from "./fork-workspace-pull-request";

const SUMMARY_LIMIT = 240;
const REPORT_LIMIT = 4000;

/** The first blocks of a Markdown text, never with an open code block. */
export function forkFirstBlocks(text: string, limit: number): string {
	let result = "";
	let whole = "";
	for (const block of text.split("\n\n")) {
		const next = result ? `${result}\n\n${block}` : block;
		if (next.length > limit) break;
		result = next;
		if ((next.match(/^`{3,}/gm) ?? []).length % 2 === 0) whole = next;
	}
	return whole;
}

function ticketTarget(flow: ForkFlow) {
	const target = flow.config.ticket;
	if (!target) throw new Error("Choose where this flow creates its tickets");
	return target;
}

/** Title and text of the pull request: the agent's own, then the facts. */
export function forkFlowPullRequestText({ run }: Pick<ForkFlow, "run">): {
	title: string;
	description: string;
} {
	const { reports, checks, sentry } = run.data;
	const change = reports.implement;
	const description =
		change?.description ||
		[
			change?.summary || reports.analyze?.summary,
			change?.points.map((point) => `- ${point}`).join("\n"),
		]
			.filter(Boolean)
			.join("\n\n");
	return {
		title: change?.title || run.title,
		description: [
			description,
			checks && `${checks.ok ? "✅" : "❌"} \`${checks.command}\``,
			sentry && `[${sentry.shortId}](${sentry.url})`,
		]
			.filter(Boolean)
			.join("\n\n"),
	};
}

async function openPullRequest(ctx: HostServiceContext, flow: ForkFlow) {
	const { run, rule, config } = flow;
	const { scm, store } = forkServices(ctx);
	const [project] = await forkScmProjects(ctx, [rule.projectId]);
	const worktree =
		run.workspaceId && getLocalWorkspace(ctx.db, run.workspaceId)?.worktreePath;
	if (!run.workspaceId || !worktree)
		throw new Error("The workspace of this flow is not there");
	if (!project)
		throw new Error("This project has no GitHub or Bitbucket repository");
	const { repository, remote } = project;
	const accounts = store
		.list()
		.filter((item) => item.provider === repository.provider && item.enabled);
	const connectionId =
		repository.provider === "github"
			? forkGithubConnectionId(ctx, rule.projectId)
			: (project.connectionId ??
				accounts.find((item) => item.isDefault)?.id ??
				(accounts.length === 1 ? accounts[0]?.id : undefined));
	if (!connectionId)
		throw new Error("Connect a Bitbucket account in Settings, then try again");
	const git = await ctx.git(worktree);
	const branch = (await git.raw(["symbolic-ref", "--short", "HEAD"])).trim();
	await git.push(remote, branch);
	const known = run.data.pullRequest;
	if (known?.state === "open")
		return scm.get(known.connectionId, known.repository, known.number);
	const target =
		config.targetBranch?.trim() ||
		(await forkGitTargetBranch(git)) ||
		(await scm.defaultBranch(connectionId, repository));
	if (!target) throw new Error("Choose the branch that gets the pull request");
	return forkCreateWorkspacePullRequest(ctx, {
		connectionId,
		repository,
		workspaceId: run.workspaceId,
		...forkFlowPullRequestText(flow),
		target,
		draft: config.draft,
	});
}

export function forkHostFlows(
	ctx: HostServiceContext,
	options: { stopped: () => boolean; kick: () => void },
): ForkFlows {
	const git = (worktree: string) => ctx.git(worktree);
	return createForkFlows(ctx, {
		...options,
		now: Date.now,
		chat: (chat, code) => forkReadFlowChat(ctx, chat, code),
		heardAt: (terminalId) =>
			ctx.terminalAgentStore.getChat(terminalId)?.lastEventAt ?? null,
		interrupt: (terminalId) => forkInterruptFlowChat(ctx, terminalId),
		worktree: (workspaceId) => {
			const workspace = getLocalWorkspace(ctx.db, workspaceId);
			return workspace && !workspace.archivedAt ? workspace.worktreePath : null;
		},
		head: async (worktree) => forkGitHead(await git(worktree)),
		dirty: async (worktree) => forkGitDirty(await git(worktree)),
		changes: async (worktree, base) =>
			forkGitChanges(await git(worktree), base),
		branchPoint: async (worktree) => forkGitBranchPoint(await git(worktree)),
		check: forkRunFlowCheck,
		findTicket: async (flow) => {
			const shortId = flow.run.data.sentry?.shortId;
			if (!shortId) return null;
			const target = ticketTarget(flow);
			const task = await forkFindTicket(
				forkServices(ctx).jira,
				target.connectionId,
				target.projectKey,
				shortId,
			);
			if (!task || task.status.category === "done") return null;
			const owner = forkFlowOfTicket(ctx, task.id);
			if (owner && owner.id !== flow.run.id)
				throw new Error(`Another flow already works on ${task.key}`);
			return toLink(task);
		},
		draftTicket: async ({ run, rule }) => {
			const { sentry } = run.data;
			if (!sentry)
				return {
					summary: run.title.slice(0, SUMMARY_LIMIT),
					description: run.data.context,
				};
			const report = await forkServices(ctx).sentry.report(
				rule.connectionId,
				sentry.id,
			);
			return {
				summary: `${sentry.title.slice(0, SUMMARY_LIMIT)} (${sentry.shortId})`,
				description: [
					run.data.context,
					forkFirstBlocks(report, REPORT_LIMIT),
				].join("\n\n"),
			};
		},
		createTicket: async (flow, draft) =>
			toLink(
				await forkCreateTicket(
					forkServices(ctx).jira,
					ticketTarget(flow),
					draft,
				),
			),
		openPullRequest: (flow) => openPullRequest(ctx, flow),
		readPullRequest: async ({ run }) => {
			const known = run.data.pullRequest;
			return known
				? forkServices(ctx).scm.get(
						known.connectionId,
						known.repository,
						known.number,
					)
				: null;
		},
		mergePullRequest: async ({ run }, method) => {
			const known = run.data.pullRequest;
			if (!known) throw new Error("This flow has no pull request");
			const { connectionId, repository, number, headCommit } = known;
			const { scm } = forkServices(ctx);
			await scm.action(connectionId, repository, number, "merge", {
				head: headCommit,
				method,
			});
			await forkFollowAppMerge(ctx, { connectionId, repository, number });
			return scm.get(connectionId, repository, number);
		},
	});
}

function toLink(task: {
	connectionId: string;
	id: string;
	key: string;
	title: string;
	url: string;
}): ForkTaskLink {
	return {
		connectionId: task.connectionId,
		taskId: task.id,
		key: task.key,
		title: task.title,
		url: task.url,
	};
}
