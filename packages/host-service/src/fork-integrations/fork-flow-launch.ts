import {
	type ForkFlowAgent,
	type ForkFlowReportKind,
	forkTaskBranch,
} from "@superset/shared/fork-integrations";
import { eq } from "drizzle-orm";
import {
	forkAutomationAttempts,
	forkJiraAutomationLaunches,
} from "../db/fork-schema";
import type { HostServiceContext } from "../types";
import { getLocalWorkspace } from "../workspaces/local-workspace-store";
import type { ForkAutomationLaunchResult } from "./fork-automation-engine";
import {
	type ForkAutomationRule,
	forkJiraStart,
} from "./fork-automation-sources";
import {
	forkAutomationSlug,
	forkAutomationWorkspace,
} from "./fork-automation-workspace";
import { forkInterruptFlowChat, forkOpenFlowChat } from "./fork-flow-chat";
import { forkGitDirty, forkGitHead } from "./fork-flow-git";
import { forkFlowPrompt } from "./fork-flow-prompts";
import {
	type ForkFlowData,
	type ForkFlowRun,
	forkFlowAttempt,
	forkFlowConfig,
	forkFlowRun,
	forkSaveFlowRun,
} from "./fork-flow-runs";
import { forkFlowCode, forkFlowError } from "./fork-flow-steps";
import { launchForkJiraAgent, prepareForkJiraLaunch } from "./fork-jira-launch";
import { forkAdvanceTask, forkLinkTask } from "./fork-jira-workflow";
import { forkServices } from "./fork-services";

type Attempt = typeof forkAutomationAttempts.$inferSelect;

const MAX_COMMENTS = 20;
const COMMENT_LIMIT = 3000;

function agentOf(
	ctx: HostServiceContext,
	rule: ForkAutomationRule,
	chosen: ForkFlowAgent | null,
): ForkFlowAgent {
	if (chosen) return chosen;
	const launch = ctx.db
		.select()
		.from(forkJiraAutomationLaunches)
		.where(eq(forkJiraAutomationLaunches.ruleId, rule.id))
		.get();
	return {
		agent: rule.agent,
		model: launch?.model ?? undefined,
		effort: launch?.effort ?? undefined,
		ultracode: launch?.ultracode ?? undefined,
		accountSelection: launch?.accountSelection ?? undefined,
	};
}

/** All the text about a problem that the app can read for an agent. */
export async function forkProblemText(
	ctx: HostServiceContext,
	{
		sentry: error,
		ticket,
	}: {
		sentry?: { connectionId: string; id: string } | null;
		ticket?: { connectionId: string; key: string } | null;
	},
): Promise<string[]> {
	const { jira, sentry } = forkServices(ctx);
	const parts: string[] = [];
	if (error) parts.push(await sentry.report(error.connectionId, error.id));
	if (ticket) {
		const task = await jira.get(ticket.connectionId, ticket.key);
		parts.push(
			[`## ${task.key}: ${task.title}`, task.url, task.description]
				.filter(Boolean)
				.join("\n\n"),
		);
		const comments = await jira
			.comments(ticket.connectionId, ticket.key)
			.catch(() => []);
		if (comments.length)
			parts.push(
				[
					"## Comments, newest first",
					...comments
						.slice(0, MAX_COMMENTS)
						.map(
							(comment) =>
								`${comment.author}, ${comment.createdAt}:\n${comment.body.slice(0, COMMENT_LIMIT)}`,
						),
				].join("\n\n"),
			);
	}
	return parts;
}

export async function forkFlowProblem(
	ctx: HostServiceContext,
	{ connectionId }: ForkAutomationRule,
	{ data }: ForkFlowRun,
): Promise<string> {
	const { context, sentry, ticket } = data;
	const parts = await forkProblemText(ctx, {
		sentry: sentry && { connectionId, id: sentry.id },
		ticket,
	});
	return [context, ...parts].filter(Boolean).join("\n\n");
}

function names(run: ForkFlowRun, rule: ForkAutomationRule) {
	const { ticket, ticketType, sentry } = run.data;
	if (ticket)
		return {
			name: `${ticket.key} ${ticket.title}`,
			branch: forkTaskBranch(ticket.key, ticket.title, ticketType),
		};
	const id = run.id.slice(0, 6);
	return {
		name: run.title,
		branch: sentry
			? `fix/${forkAutomationSlug(sentry.shortId)}-${id}`
			: `automation/${forkAutomationSlug(run.title || rule.name)}-${id}`,
	};
}

/** Starts the turn of a flow that `attempt` stands for. */
export async function forkLaunchFlowAttempt(
	ctx: HostServiceContext,
	rule: ForkAutomationRule,
	attempt: Attempt,
	stopped: () => boolean,
): Promise<ForkAutomationLaunchResult> {
	let run = attempt.flowRunId ? forkFlowRun(ctx, attempt.flowRunId) : null;
	const current = () => {
		run = run && forkFlowRun(ctx, run.id);
		return run?.state === "working" &&
			forkFlowAttempt(ctx, run)?.id === attempt.id
			? run
			: null;
	};
	const save = (
		data: Partial<ForkFlowData>,
		fields: { workspaceId?: string } = {},
	) => {
		const known = current();
		if (known)
			run = forkSaveFlowRun(ctx, known, { ...fields, data }, Date.now());
	};
	const cancel = (terminalId: string | null = null) => {
		if (terminalId) forkInterruptFlowChat(ctx, terminalId);
		ctx.db
			.update(forkAutomationAttempts)
			.set({ state: "cancelled" })
			.where(eq(forkAutomationAttempts.id, attempt.id))
			.run();
		return { workspaceId: attempt.workspaceId ?? "", terminalId };
	};
	const config = forkFlowConfig(rule, run);
	const kind: ForkFlowReportKind = attempt.flowTask ?? "analyze";
	if (!current() || !run || !config) return cancel();
	const choice = agentOf(
		ctx,
		rule,
		kind === "implement"
			? config.implementAgent
			: kind === "review"
				? config.reviewAgent
				: null,
	);
	const launch = await prepareForkJiraLaunch(ctx, choice.agent, {
		surface: "chat",
		model: choice.model,
		effort: choice.effort,
		ultracode: choice.ultracode,
		accountSelection: choice.accountSelection,
	});
	if (stopped()) throw new Error("Host is stopping");
	const id = run.workspaceId ?? attempt.workspaceId;
	if (!id) throw new Error("The run has no workspace");
	const { ticket } = run.data;
	const workspaceId = await forkAutomationWorkspace(ctx, rule, {
		id,
		...names(run, rule),
		task: ticket ?? null,
	});
	if (ticket) forkLinkTask(ctx, workspaceId, ticket);
	const worktree = getLocalWorkspace(ctx.db, workspaceId)?.worktreePath;
	if (!worktree) throw new Error("The workspace of this flow is not there");
	const git = await ctx.git(worktree);
	save(
		run.data.base
			? {}
			: { base: await forkGitHead(git), dirty: await forkGitDirty(git) },
		{ workspaceId },
	);
	const chat = attempt.continueTerminalId
		? await forkOpenFlowChat(ctx, {
				workspaceId,
				terminalId: attempt.continueTerminalId,
				sessionId: null,
			})
		: null;
	if (!current()) return cancel();
	const prompt = forkFlowPrompt({
		kind,
		instructions:
			kind === "analyze"
				? rule.prompt
				: kind === "implement"
					? config.implementPrompt
					: config.reviewPrompt,
		request: attempt.prompt || null,
		note: kind === "implement" ? (run.data.note ?? null) : null,
		data: chat ? "" : await forkFlowProblem(ctx, rule, run),
		reports: run.data.reports,
		base: run.data.base ?? null,
		continued: !!chat,
		code: forkFlowCode(attempt),
		language: config.language,
	});
	if (stopped()) throw new Error("Host is stopping");
	if (!current()) return cancel();
	const started = chat
		? { terminalId: chat.terminalId, sessionId: chat.sessionId }
		: await launchForkJiraAgent(ctx, {
				...launch,
				workspaceId,
				agent: choice.agent,
				prompt,
			}).then((result) => ({
				terminalId: result.sessionId,
				sessionId: result.chatSessionId ?? null,
			}));
	chat?.send(prompt);
	if (!current()) return cancel(started.terminalId);
	const moves = kind === "implement" && !!ticket && !run.data.started;
	save({
		chats: { ...run.data.chats, [kind]: started },
		...(moves ? { started: true } : {}),
	});
	if (moves && ticket)
		ctx.db
			.update(forkAutomationAttempts)
			.set({
				jiraMove: await forkAdvanceTask(
					ctx,
					ticket,
					"automation",
					forkJiraStart(rule),
				).catch((error) => ({
					outcome: "failed" as const,
					detail: forkFlowError(error),
					retry: false,
				})),
			})
			.where(eq(forkAutomationAttempts.id, attempt.id))
			.run();
	return { workspaceId, terminalId: started.terminalId };
}
