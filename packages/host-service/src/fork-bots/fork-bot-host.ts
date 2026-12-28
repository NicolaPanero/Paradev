import { resolveAgentLaunchPresetId } from "@superset/shared/agent-models";
import { acpHarnessForPreset } from "../chat-v3/acpCatalogue";
import { forkAutomationRule } from "../fork-integrations/fork-automation-engine";
import { forkProblemText } from "../fork-integrations/fork-flow-launch";
import {
	launchForkJiraAgent,
	prepareForkJiraLaunch,
} from "../fork-integrations/fork-jira-launch";
import { resolveHostAgentConfig } from "../terminal-agents/agent-config";
import { seedWorkspaceAgentTrust } from "../trpc/router/workspace-creation/shared/seed-agent-trust";
import { workspacesRouter } from "../trpc/router/workspaces/workspaces";
import type { HostServiceContext } from "../types";
import { getLocalWorkspace } from "../workspaces/local-workspace-store";
import type { ForkBotDeps } from "./fork-bot-deps";
import { createForkBots, type ForkBots } from "./fork-bot-engine";
import {
	forkBotHome,
	forkBotProjects,
	forkKeepBotMemory,
	forkLeaveBotHome,
} from "./fork-bot-home";
import { forkRequireCurrent } from "./fork-bot-policy";
import { forkEndsQuietly, forkSetQuietTurns } from "./fork-bot-quiet";
import { forkCanProtect } from "./fork-bot-sandbox";
import type { ForkBotEventRow } from "./fork-bot-store";

const LOOK_MS = 60_000;
/** Chats report several changes at once when a turn ends. */
const SETTLE_MS = 300;

async function launch(
	ctx: HostServiceContext,
	{
		workspaceId,
		agent: chosen,
		bot,
		projectId,
		manual,
		prompt,
		mode,
	}: Parameters<ForkBotDeps["launch"]>[0],
): ReturnType<ForkBotDeps["launch"]> {
	const { agent, ...choice } = chosen;
	const input = await prepareForkJiraLaunch(ctx, agent, {
		surface: "chat",
		...choice,
	});
	const workspace = getLocalWorkspace(ctx.db, workspaceId);
	const config = resolveHostAgentConfig(ctx.db, agent);
	if (workspace && config && bot.profile === "full")
		await seedWorkspaceAgentTrust(ctx.db, workspace, config);
	const harness =
		config &&
		acpHarnessForPreset(
			resolveAgentLaunchPresetId(config.presetId, config.command),
		);
	const current = forkRequireCurrent(ctx, bot, projectId);
	if (
		!workspace ||
		(projectId
			? workspace.projectId !== projectId ||
				!forkBotProjects(ctx, [projectId]).length
			: current.workspaceId !== workspaceId) ||
		(current.paused && !manual)
	)
		throw new Error("Bot stopped or project unavailable");
	const restricted = bot.profile !== "full";
	if (restricted && !forkCanProtect(harness))
		throw new Error("Protected bots need Claude, Codex, Cursor or Grok");
	const started = await launchForkJiraAgent(ctx, {
		...input,
		workspaceId,
		agent,
		prompt,
		...(!restricted && mode && mode.harness === harness
			? { mode: mode.mode }
			: {}),
	});
	if (!started.chatSessionId)
		throw new Error("This agent cannot chat on this computer");
	return { sessionId: started.chatSessionId, terminalId: started.sessionId };
}

async function details(
	ctx: HostServiceContext,
	{ source, ruleId, target }: ForkBotEventRow,
): Promise<string> {
	const rule = ruleId && forkAutomationRule(ctx, ruleId);
	if (!rule || !target) return "";
	const { connectionId } = rule;
	const parts = await forkProblemText(ctx, {
		ticket: source === "jira" ? { connectionId, key: target } : null,
		sentry: source === "sentry" ? { connectionId, id: target } : null,
	});
	return parts.join("\n\n");
}

let bots: ForkBots | null = null;

/** The bots of this host, or null before it is ready. */
export function forkBotsOfHost(): ForkBots | null {
	return bots;
}

export function startForkBots(ctx: HostServiceContext): () => Promise<void> {
	let stopped = false;
	let soon: ReturnType<typeof setTimeout> | null = null;
	const own = createForkBots(ctx, {
		now: Date.now,
		stopped: () => stopped,
		startedAt: Date.now(),
		home: (bot) => forkBotHome(ctx, bot),
		leave: (workspaceId) => forkLeaveBotHome(ctx, workspaceId),
		keepMemory: (bot) => forkKeepBotMemory(ctx, bot),
		project: (id) => forkBotProjects(ctx, [id])[0] ?? null,
		details: (event) => details(ctx, event),
		launch: (input) => launch(ctx, input),
		workspace: async (input) => {
			const { workspace } = await workspacesRouter
				.createCaller(ctx)
				.create(input);
			return { id: workspace.id, branch: workspace.branch };
		},
	});
	bots = own;
	forkSetQuietTurns((chat) => forkEndsQuietly(ctx, chat));
	const look = () => {
		if (stopped || soon) return;
		soon = setTimeout(() => {
			soon = null;
			own.advance();
		}, SETTLE_MS);
	};
	ctx.terminalAgentStore.on("change", look);
	const timer = setInterval(() => own.advance(), LOOK_MS);
	timer.unref();
	look();
	return async () => {
		stopped = true;
		if (bots === own) {
			bots = null;
			forkSetQuietTurns(null);
		}
		if (soon) clearTimeout(soon);
		clearInterval(timer);
		ctx.terminalAgentStore.off("change", look);
		own.stop();
		await own.idle();
	};
}
