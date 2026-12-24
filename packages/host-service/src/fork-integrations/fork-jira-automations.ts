import { forkTaskBranch } from "@superset/shared/fork-integrations";
import { eq } from "drizzle-orm";
import {
	forkAutomationAttempts,
	forkJiraAutomationLaunches,
} from "../db/fork-schema";
import { forkBotsOfHost, startForkBots } from "../fork-bots/fork-bot-host";
import type { HostServiceContext } from "../types";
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
	forkJiraStart,
} from "./fork-automation-sources";
import {
	forkAutomationSlug,
	forkAutomationWorkspace,
} from "./fork-automation-workspace";
import type { ForkFlows } from "./fork-flow-driver";
import { forkHostFlows } from "./fork-flow-host";
import { forkLaunchFlowAttempt } from "./fork-flow-launch";
import { launchForkJiraAgent, prepareForkJiraLaunch } from "./fork-jira-launch";
import { forkCheckJiraMerges } from "./fork-jira-merge";
import { forkAdvanceTask, forkLinkedTasks } from "./fork-jira-workflow";
import { forkServices } from "./fork-services";

type Attempt = typeof forkAutomationAttempts.$inferSelect;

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
				ultracode: options.ultracode ?? undefined,
			})
		: {};
	const id = attempt.workspaceId;
	if (!id) throw new Error("The run has no workspace");
	const jiraTask =
		rule.options.sourceKind === "jira" && attempt.target
			? await forkServices(ctx).jira.get(rule.connectionId, attempt.target)
			: null;
	const prompt = [attempt.prompt, jiraTask?.description]
		.filter(Boolean)
		.join("\n\n");
	if (stopped()) throw new Error("Host is stopping");
	const day = new Date().toISOString().slice(0, 10);
	const workspaceId = await forkAutomationWorkspace(ctx, rule, {
		id,
		name: jiraTask ? `${jiraTask.key} ${jiraTask.title}` : attempt.title,
		branch: jiraTask
			? forkTaskBranch(jiraTask.key, jiraTask.title, jiraTask.type?.name)
			: `automation/${forkAutomationSlug(rule.name)}-${day}-${attempt.id.slice(0, 6)}`,
		task: jiraTask && {
			connectionId: rule.connectionId,
			taskId: jiraTask.id,
			key: jiraTask.key,
			title: jiraTask.title,
			url: jiraTask.url,
		},
	});
	if (workspaceId !== id)
		ctx.db
			.update(forkAutomationAttempts)
			.set({ workspaceId })
			.where(eq(forkAutomationAttempts.id, attempt.id))
			.run();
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
let flows: ForkFlows | null = null;

/** Runs a check now instead of waiting for the next minute. */
export function forkKickAutomations(): void {
	kick?.();
}

/** The flows of this host, or null before it is ready. */
export function forkFlowsOfHost(): ForkFlows | null {
	return flows;
}

export function forkAutomationDeps(
	ctx: HostServiceContext,
	stopped: () => boolean,
	advanceFlows?: ForkFlows["advance"],
): ForkAutomationDeps {
	return {
		now: Date.now,
		stopped,
		advanceFlows,
		wakeBot: (botId) => forkBotsOfHost()?.advance(botId),
		sources: forkAutomationSources(ctx),
		launch: (rule, attempt) =>
			attempt.flowRunId
				? forkLaunchFlowAttempt(ctx, rule, attempt, stopped)
				: forkLaunchAutomationAttempt(ctx, rule, attempt, stopped),
	};
}

export function startForkJiraAutomations(ctx: HostServiceContext) {
	let stopped = false;
	let running: Promise<void> | null = null;
	let again: "scan" | "start" | null = null;
	let recovered = false;
	let changed = false;
	const own = forkHostFlows(ctx, {
		stopped: () => stopped,
		kick: () => tick(false),
	});
	flows = own;
	const stopBots = startForkBots(ctx);
	const deps = forkAutomationDeps(ctx, () => stopped, own.advance);
	const watch = forkAgentWatch(ctx);
	const follow = async () => {
		if (!recovered) {
			forkRecoverAutomations(ctx, Date.now(), await forkLiveRunIds(ctx, watch));
			recovered = true;
		}
		return forkReconcileAutomations(ctx, watch, Date.now());
	};
	const tick = (scan = true) => {
		if (stopped) return;
		if (running) {
			again = scan || again === "scan" ? "scan" : "start";
			return;
		}
		running = follow()
			.catch((error) =>
				console.warn("[fork-automations] could not follow the runs", error),
			)
			.then(() =>
				stopped ? undefined : forkRunAutomationTick(ctx, deps, scan),
			)
			.then(() => (stopped || !scan ? undefined : forkCheckJiraMerges(ctx)))
			.catch((error) => console.warn("[fork-automations] check failed", error))
			.finally(() => {
				running = null;
				const next = again;
				again = null;
				if (next && !stopped) tick(next === "scan");
			});
	};
	kick = () => tick();
	const onAgentChange = () => {
		if (changed || !recovered) return;
		changed = true;
		// The store changes before the lifecycle event of the same turn is sent.
		queueMicrotask(() => {
			changed = false;
			if (stopped) return;
			follow()
				.then((released) => {
					own.advance();
					if (released > 0) tick(false);
				})
				.catch((error) =>
					console.warn("[fork-automations] could not follow the runs", error),
				);
		});
	};
	ctx.terminalAgentStore.on("change", onAgentChange);
	const timer = setInterval(() => tick(), 60_000);
	timer.unref();
	tick();
	return async () => {
		stopped = true;
		kick = null;
		if (flows === own) flows = null;
		own.stop();
		ctx.terminalAgentStore.off("change", onAgentChange);
		clearInterval(timer);
		await stopBots();
		await running;
	};
}
