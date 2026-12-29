import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { HostDb } from "../../../db";
import {
	autoCompactRule,
	forkAutoCompactStore,
	validAutoCompactValue,
} from "../../../fork-auto-compact/fork-auto-compact";
import {
	claudePercent,
	forkAutoCompactDefault,
} from "../../../fork-auto-compact/fork-auto-compact-default";
import {
	applyClaudePercent,
	forkClaudeThresholds,
} from "../../../fork-auto-compact/fork-claude-threshold";
import {
	getTerminalBaseEnv,
	waitForTerminalBaseEnv,
} from "../../../terminal/env";
import {
	agentLaunchEnv,
	type ResolvedHostAgentConfig,
	resolveHostAgentConfig,
} from "../../../terminal-agents/agent-config";
import { protectedProcedure } from "../../index";
import { selectedAccountEnv } from "./account-selection";
import { readContextBreakdown } from "./fork-context-breakdown";

const agentInput = z.object({ agent: z.string().min(1) });
const accountInput = agentInput.extend({
	accountSelection: z.string().min(1).max(4096).nullable().optional(),
});

async function launchEnv(
	db: HostDb,
	agent: ResolvedHostAgentConfig,
	accountSelection: string | null | undefined,
): Promise<NodeJS.ProcessEnv> {
	await waitForTerminalBaseEnv();
	const env = agentLaunchEnv(db, agent);
	const account =
		accountSelection !== undefined &&
		(agent.presetId === "claude" || agent.presetId === "codex")
			? await selectedAccountEnv(agent, env, accountSelection)
			: env;
	return { ...getTerminalBaseEnv(), ...account };
}

export const forkAutoCompactProcedures = {
	autoCompact: protectedProcedure
		.input(accountInput)
		.query(async ({ ctx, input }) => {
			const agent = resolveHostAgentConfig(ctx.db, input.agent);
			if (!agent || !autoCompactRule(agent.presetId)) return null;
			const value = forkAutoCompactStore().read(agent);
			const rule = autoCompactRule(agent.presetId, value);
			if (!rule) return null;
			const configured = await launchEnv(ctx.db, agent, input.accountSelection)
				.then((env) => forkAutoCompactDefault(agent.presetId, env))
				.catch(() => null);
			return { ...rule, value, configured };
		}),
	/**
	 * Where Claude compacts on its own. It depends on the account, the model and
	 * the conversation, so an open chat is asked first.
	 */
	autoCompactThreshold: protectedProcedure
		.input(
			accountInput.extend({
				model: z.string().min(1).max(256).nullish(),
				terminalId: z.string().min(1).max(128).nullish(),
			}),
		)
		.query(async ({ ctx, input }) => {
			const agent = resolveHostAgentConfig(ctx.db, input.agent);
			if (agent?.presetId !== "claude") return null;
			const env = await launchEnv(ctx.db, agent, input.accountSelection).catch(
				(): NodeJS.ProcessEnv => ({
					CLAUDE_CONFIG_DIR: input.accountSelection ?? undefined,
				}),
			);
			const usage = input.terminalId
				? await readContextBreakdown(ctx, input.terminalId)
				: null;
			const threshold = forkClaudeThresholds().resolve(
				[agent.id, env.CLAUDE_CONFIG_DIR ?? null, input.model ?? null],
				usage,
			);
			return threshold === null
				? null
				: applyClaudePercent(threshold, claudePercent(env));
		}),
	setAutoCompact: protectedProcedure
		.input(
			agentInput.extend({ value: z.number().int().nonnegative().nullable() }),
		)
		.mutation(({ ctx, input }) => {
			const agent = resolveHostAgentConfig(ctx.db, input.agent);
			if (!agent || !autoCompactRule(agent.presetId))
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "agent_config_unavailable",
				});
			if (
				input.value !== null &&
				!validAutoCompactValue(agent.presetId, input.value)
			)
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "invalid_auto_compact_value",
				});
			forkAutoCompactStore().write(agent, input.value);
			return input.value;
		}),
};
