import { presetForAcpHarness, ULTRACODE_OPTION_ID } from "@superset/chat/core";
import type { HarnessFactory, ResolveAttachment } from "@superset/chat-runtime";
import { createAcpAdapter } from "@superset/chat-runtime";
import {
	DEFAULT_EFFORT_ID,
	getAgentModelSupport,
} from "@superset/shared/agent-models";
import type { HostDb } from "../db";
import { forkBotSandbox } from "../fork-bots/fork-bot-sandbox";
import { forkLaunchIsRouted } from "../trpc/router/agent-router/fork-default-route";
import { captureSessionAccount } from "../trpc/router/usage/session-account/session-account";
import { ACP_HARNESSES } from "./acpCatalogue";
import { type AcpLaunch, resolveAcpLaunch } from "./acpLaunch";
import { storeAgentImage } from "./agentImages";
import type { ChatAgentBridge } from "./chatAgentBridge";
import { chatAccountUsesApiCredentials } from "./forkChatAccount";
import { startInFullAccess } from "./forkFullAccessStart";
import { forkGeminiAuthMethod } from "./forkGeminiAuth";
import { forkGrokAuthMethod } from "./forkGrokAuth";
import { forkQuotaRecoveryHarness } from "./forkQuotaRecoveryHarness";
import { withForkRelaunchAccount } from "./forkRelaunchAccount";

export function acpHarnessFactory(
	harness: string,
	db: HostDb,
	resolveAttachment: ResolveAttachment,
	agents?: ChatAgentBridge,
	discovery?: { launch: AcpLaunch; startupTimeoutMs: number },
	createAdapter: typeof createAcpAdapter = createAcpAdapter,
): HarnessFactory | null {
	const config = ACP_HARNESSES[harness];
	if (!config) return null;
	const preset = presetForAcpHarness(harness);
	// Discovery reads what the agent runs on its own, so it takes no default of ours.
	const defaultModelId =
		preset && !discovery
			? getAgentModelSupport(preset)?.defaultModel
			: undefined;

	return (requested) => {
		const options = withForkRelaunchAccount(requested);
		const sandbox = discovery ? null : forkBotSandbox(db, options);
		const entry = sandbox?.entry(config) ?? config;
		return forkQuotaRecoveryHarness(
			db,
			harness,
			sandbox?.options ?? options,
			(savedSelection, captured, usable) => {
				let accountSelection = savedSelection;
				let authMethodId = entry.authMethodId;
				const adapter = createAdapter({
					command: entry.binary,
					...(discovery
						? { startupTimeoutMs: discovery.startupTimeoutMs }
						: {}),
					replanFromModeId: entry.replanFromModeId,
					startModelMeta: entry.startModelMeta,
					forkAtMessage: entry.forkAtMessage === true,
					forkCursorModelSelection: harness === "cursor-acp",
					forkGrokContextUsage: harness === "grok-acp",
					forkTypedFailures: harness === "codex-acp" && sandbox !== null,
					forkBooleanConfigIds:
						harness === "claude-acp" ? [ULTRACODE_OPTION_ID] : [],
					get authMethodId() {
						return authMethodId;
					},
					...(entry.protocolVersion
						? { protocolVersion: entry.protocolVersion }
						: {}),
					wholeUserMessageReplay: entry.wholeUserMessageReplay,
					cwd: options.cwd,
					resolveAttachment,
					storeImage: storeAgentImage,
					...(entry.startModeId ? { defaultModeId: entry.startModeId } : {}),
					...(defaultModelId ? { defaultModelId } : {}),
					...(discovery ? {} : { defaultEffortId: DEFAULT_EFFORT_ID }),
					...(entry.failureReply ? { failureReply: entry.failureReply } : {}),
					...(entry.clientApprovalModes ? { clientApprovalModes: true } : {}),
					onSpawn: (pid) => {
						if (!discovery) agents?.spawned(options.sessionId, pid);
					},
					launch: async () => {
						if (usable && !discovery) accountSelection = await usable();
						const launch =
							discovery?.launch ??
							(await resolveAcpLaunch(db, { ...options, accountSelection }));
						const env = launch.env;
						if (harness === "gemini-acp")
							authMethodId = forkGeminiAuthMethod(env, entry.authMethodId);
						if (harness === "grok-acp")
							authMethodId = forkGrokAuthMethod(env, entry.authMethodId);
						if (!discovery) {
							if (entry.binary === "claude" || entry.binary === "codex")
								await agents?.launching(
									options.sessionId,
									entry.binary,
									env,
									launch.identity.command,
									options.relaunchAccountKey,
								);
							agents?.launched?.(options.sessionId, env);
							await captureSessionAccount(
								entry.binary,
								(entry.binary === "codex"
									? env.CODEX_HOME
									: env.CLAUDE_CONFIG_DIR) ?? "",
								chatAccountUsesApiCredentials(entry.binary, env),
							)
								.then(async (account) => {
									if (account) {
										if (!(await forkLaunchIsRouted(account.agent, env)))
											captured(account);
										agents?.accountCaptured(options.sessionId, account);
									}
								})
								.catch(() => undefined);
						}
						return sandbox ? sandbox.launch(launch) : launch;
					},
				});
				if (sandbox?.protected) return sandbox.wrap(adapter);
				return discovery
					? adapter
					: startInFullAccess(adapter, entry.startModeId);
			},
		);
	};
}

export function acpHarnessEntries(
	db: HostDb,
	resolveAttachment: ResolveAttachment,
	agents?: ChatAgentBridge,
): [string, HarnessFactory][] {
	const entries: [string, HarnessFactory][] = [];
	for (const harness of Object.keys(ACP_HARNESSES)) {
		const factory = acpHarnessFactory(harness, db, resolveAttachment, agents);
		if (factory) entries.push([harness, factory]);
	}
	return entries;
}
