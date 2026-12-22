import {
	forkDefaultAutomationTags,
	forkTaskBranch,
} from "@superset/shared/fork-integrations";
import { eq } from "drizzle-orm";
import {
	forkAutomationAttempts,
	forkJiraAutomationLaunches,
} from "../db/fork-schema";
import { workspacesRouter } from "../trpc/router/workspaces/workspaces";
import type { HostServiceContext } from "../types";
import { getLocalWorkspace } from "../workspaces/local-workspace-store";
import {
	type ForkAutomationDeps,
	type ForkAutomationLaunchResult,
	forkRecoverAutomations,
	forkRunAutomationTick,
} from "./fork-automation-engine";
import {
	forkAgentWatch,
	forkLiveRunIds,
	forkReconcileAutomations,
} from "./fork-automation-reconcile";
import {
	type ForkAutomationRule,
	forkAutomationSources,
	forkAutomationWorkspaceTags,
	forkJiraStart,
} from "./fork-automation-sources";
import { launchForkJiraAgent, prepareForkJiraLaunch } from "./fork-jira-launch";
import { forkCheckJiraMerges } from "./fork-jira-merge";
import {
	forkAdvanceTask,
	forkLinkedTasks,
	forkLinkTask,
} from "./fork-jira-workflow";
import { forkServices } from "./fork-services";

type Attempt = typeof forkAutomationAttempts.$inferSelect;

function slug(value: string): string {
	return (
		value
			.normalize("NFKD")
			.replace(/[̀-ͯ]/g, "")
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-|-$/g, "")
			.slice(0, 40) || "run"
	);
}

/** Creates or reuses the run's workspace, then starts the rule's agent in it. */
export async function forkLaunchAutomationAttempt(
	ctx: HostServiceContext,
	rule: ForkAutomationRule,
	attempt: Attempt,
	stopped: () => boolean = () => false,
): Promise<ForkAutomationLaunchResult> {
	const options = ctx.db
		.select()
		.from(forkJiraAutomationLaunches)
		.where(eq(forkJiraAutomationLaunches.ruleId, rule.id))
		.get();
	const launch = options
		? await prepareForkJiraLaunch(ctx, rule.agent, {
				surface: options.surface,
				model: options.model ?? undefined,
				accountSelection: options.accountSelection ?? undefined,
				effort: options.effort ?? undefined,
			})
		: {};
	let workspaceId = attempt.workspaceId;
	if (!workspaceId) throw new Error("The run has no workspace");
	const existing = getLocalWorkspace(ctx.db, workspaceId);
	if (existing?.archivedAt)
		throw new Error("The workspace for this run is archived");
	let prompt = attempt.prompt;
	const jiraTask =
		rule.options.sourceKind === "jira" && attempt.target
			? await forkServices(ctx).jira.get(rule.connectionId, attempt.target)
			: null;
	if (jiraTask?.description) prompt = `${prompt}\n\n${jiraTask.description}`;
	if (stopped()) throw new Error("Host is stopping");
	if (!existing) {
		const day = new Date().toISOString().slice(0, 10);
		const created = await workspacesRouter.createCaller(ctx).create({
			id: workspaceId,
			projectId: rule.projectId,
			name: jiraTask ? `${jiraTask.key} ${jiraTask.title}` : attempt.title,
			branch: jiraTask
				? forkTaskBranch(jiraTask.key, jiraTask.title, jiraTask.type?.name)
				: `automation/${slug(rule.name)}-${day}-${attempt.id.slice(0, 6)}`,
			tags:
				forkAutomationWorkspaceTags(rule) ??
				forkDefaultAutomationTags(rule.options.sourceKind),
		});
		// An issue run again gets the workspace that already has its branch.
		if (created.workspace.id !== workspaceId) {
			workspaceId = created.workspace.id;
			ctx.db
				.update(forkAutomationAttempts)
				.set({ workspaceId })
				.where(eq(forkAutomationAttempts.id, attempt.id))
				.run();
		}
		if (jiraTask)
			forkLinkTask(ctx, workspaceId, {
				connectionId: rule.connectionId,
				taskId: jiraTask.id,
				key: jiraTask.key,
				title: jiraTask.title,
				url: jiraTask.url,
			});
	}
	if (stopped()) throw new Error("Host is stopping");
	const result = await launchForkJiraAgent(ctx, {
		...launch,
		workspaceId,
		agent: rule.agent,
		prompt,
	});
	if (jiraTask) {
		const link = forkLinkedTasks(ctx, workspaceId).find(
			(task) =>
				task.connectionId === rule.connectionId && task.taskId === jiraTask.id,
		);
		if (link) {
			const jiraMove = await forkAdvanceTask(
				ctx,
				{ ...link, key: jiraTask.key },
				"automation",
				forkJiraStart(rule),
			);
			ctx.db
				.update(forkAutomationAttempts)
				.set({ jiraMove })
				.where(eq(forkAutomationAttempts.id, attempt.id))
				.run();
		}
	}
	return { workspaceId, terminalId: result.sessionId };
}

let kick: (() => void) | null = null;

/** Runs a check now instead of waiting for the next minute. */
export function forkKickAutomations(): void {
	kick?.();
}

export function forkAutomationDeps(
	ctx: HostServiceContext,
	stopped: () => boolean,
): ForkAutomationDeps {
	return {
		now: Date.now,
		stopped,
		sources: forkAutomationSources(ctx),
		launch: (rule, attempt) =>
			forkLaunchAutomationAttempt(ctx, rule, attempt, stopped),
	};
}

export function startForkJiraAutomations(ctx: HostServiceContext) {
	let stopped = false;
	let running: Promise<void> | null = null;
	let again = false;
	let recovered = false;
	let changed = false;
	const deps = forkAutomationDeps(ctx, () => stopped);
	const watch = forkAgentWatch(ctx);
	const follow = async () => {
		if (!recovered) {
			forkRecoverAutomations(ctx, Date.now(), await forkLiveRunIds(ctx, watch));
			recovered = true;
		}
		return forkReconcileAutomations(ctx, watch, Date.now());
	};
	const tick = () => {
		if (stopped) return;
		if (running) {
			again = true;
			return;
		}
		running = follow()
			.catch((error) =>
				console.warn("[fork-automations] could not follow the runs", error),
			)
			.then(() => (stopped ? undefined : forkRunAutomationTick(ctx, deps)))
			.then(() => (stopped ? undefined : forkCheckJiraMerges(ctx)))
			.catch((error) => console.warn("[fork-automations] check failed", error))
			.finally(() => {
				running = null;
				if (again && !stopped) {
					again = false;
					tick();
				}
			});
	};
	kick = tick;
	const onAgentChange = () => {
		if (changed || !recovered) return;
		changed = true;
		// The store changes before the lifecycle event of the same turn is sent.
		queueMicrotask(() => {
			changed = false;
			if (stopped) return;
			follow()
				.then((released) => {
					if (released > 0) tick();
				})
				.catch((error) =>
					console.warn("[fork-automations] could not follow the runs", error),
				);
		});
	};
	ctx.terminalAgentStore.on("change", onAgentChange);
	const timer = setInterval(tick, 60_000);
	timer.unref();
	tick();
	return async () => {
		stopped = true;
		kick = null;
		ctx.terminalAgentStore.off("change", onAgentChange);
		clearInterval(timer);
		await running;
	};
}
