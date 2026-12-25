import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { terminalColorsSchema } from "@superset/shared/terminal-colors";
import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { bridgeCursorSession } from "../../../chat-v3/cursorSessionBridge/cursorSessionBridge";
import { copyClaudeSessionToFolder } from "../../../chat-v3/forkMoveClaudeSession";
import type { HostDb } from "../../../db/db";
import {
	sessionLineageEdges,
	sessionLineageNodes,
} from "../../../db/fork-schema";
import { projects, workspaces } from "../../../db/schema";
import { chatProvenance } from "../../../session-transfer/chatProvenance";
import {
	externalSessionStore,
	folderOf,
	listExternalSessions,
	projectFolders,
	runTxcriptCli,
	txcriptCliPath,
	type UnreadableStore,
} from "../../../session-transfer/externalSessions";
import {
	buildContextHandoffPrompt,
	contextHandoffBudget,
	selectHandoffHistory,
} from "../../../session-transfer/fork-context-handoff";
import {
	readHandoffHistory,
	readHandoffSourcePage,
} from "../../../session-transfer/fork-context-history";
import { createExternalSessionsCache } from "../../../session-transfer/fork-external-sessions-cache";
import { targetContextWindow } from "../../../session-transfer/fork-reported-window";
import {
	inNativeSourceFolder,
	requireNativeWorkspaceFolder,
} from "../../../session-transfer/fork-workspace-folders";
import { TransferJobs } from "../../../session-transfer/jobs";
import {
	type LineageNode,
	LocalLineageStore,
} from "../../../session-transfer/lineage";
import { lineageResumeLaunch } from "../../../session-transfer/lineage-resume";
import {
	ContextTransferProvider,
	type TransferResult,
} from "../../../session-transfer/provider";
import {
	isVerifiedNativeAgent,
	pinNativeProfile,
	TRANSFER_AGENTS,
} from "../../../session-transfer/registry";
import {
	defaultNativeStore,
	locatePeerSessionReference,
	targetNativeStore,
} from "../../../session-transfer/stores";
import { TxcriptTransferProvider } from "../../../session-transfer/txcript";
import { transcriptSession } from "../../../terminal/terminal";
import {
	agentLaunchEnv,
	type ResolvedHostAgentConfig,
	resolveHostAgentConfig,
} from "../../../terminal-agents/agent-config";
import { terminalHarnessSession } from "../../../terminal-agents/harness-session-ref";
import { hasHarnessSession } from "../../../terminal-agents/harness-sessions";
import { claudeSessionFiles } from "../../../terminal-agents/harness-sessions/claude";
import { codexSessionFiles } from "../../../terminal-agents/harness-sessions/codex";
import { getTerminalAgentBinding } from "../../../terminal-agents/persistence";
import { isTrustedTranscriptPath } from "../../../terminal-agents/transcript-path";
import type { HostServiceContext } from "../../../types";
import { notTombstoned } from "../../../workspaces/archive-state";
import { protectedProcedure, router } from "../../index";
import {
	agentAccountOptions,
	selectedAccountEnv,
} from "../agents/account-selection";
import {
	type AgentRunInput,
	type AgentRunResult,
	runAgentInWorkspace,
} from "../agents/agents";
import { terminalLaunchConfigId } from "../agents/fork-launch";
import { toTerminalSessionError } from "../terminal/errors";
import { discoverClaudeProfiles, discoverCodexHomes } from "../usage/profiles";
import { removedWorktreeRoots, sessionFolder } from "./fork-removed-worktrees";
import { chatSourceAccountEnv } from "./fork-source-account";

type Prepared = {
	result?: Extract<TransferResult, { mode: "native" }>;
	launch: AgentRunInput;
	lineageNodeId?: string;
	launchPromise?: Promise<AgentRunResult>;
};
const jobs = new TransferJobs<Prepared>();
const chatJobs = new TransferJobs<
	Extract<TransferResult, { mode: "native" }>
>();
const nodeLaunches = new Map<string, Promise<AgentRunResult>>();
const inputSchema = z.object({
	workspaceId: z.string().uuid(),
	terminalId: z.string().uuid(),
	targetConfigId: z.string().uuid(),
	transferId: z.string().uuid(),
});

async function pinTargetProfile(
	config: ResolvedHostAgentConfig,
	launchEnv: Record<string, string>,
	selection?: string | null,
) {
	// Absolute CLI commands bypass Superset's identity wrapper. Cursor
	// hooks use this native CLI marker to distinguish it from the IDE.
	if (config.presetId === "cursor-agent")
		return { ...launchEnv, CURSOR_AGENT: "1" };
	if (config.presetId !== "claude" && config.presetId !== "codex")
		return launchEnv;
	if (selection !== undefined)
		return selectedAccountEnv(config, launchEnv, selection);
	const target = TRANSFER_AGENTS[config.presetId];
	const selected =
		launchEnv[target.profileKey] || process.env[target.profileKey];
	const profile = await realpath(selected || join(homedir(), target.home));
	return pinNativeProfile(
		launchEnv,
		config.presetId,
		selected ? profile : null,
	);
}

/** The source account's profile, or null for the default one. */
async function sourceProfileOverride(
	agent: LineageNode["agent"],
	canonicalSourceRoot: string,
): Promise<string | null> {
	if (agent !== "claude" && agent !== "codex") return null;
	const defaultPath = join(homedir(), TRANSFER_AGENTS[agent].home);
	const defaultProfile = await realpath(defaultPath).catch(() => defaultPath);
	return dirname(canonicalSourceRoot) !== defaultProfile
		? dirname(canonicalSourceRoot)
		: null;
}

/** Where a chat's native session is stored, for txcript to read. */
async function resolveChatSource(
	ctx: { db: HostDb },
	input: {
		workspaceId: string;
		sourceConfigId: string;
		sourceSessionId: string;
		sourceAccountSelection?: string | null;
		sourceExternal?: boolean;
	},
) {
	const workspace = ctx.db
		.select()
		.from(workspaces)
		.where(and(eq(workspaces.id, input.workspaceId), notTombstoned))
		.get();
	const sourceConfig = resolveHostAgentConfig(ctx.db, input.sourceConfigId);
	if (!workspace || !sourceConfig) throw new Error("session_unavailable");
	const sourceAgent = sourceConfig.presetId;
	if (!isVerifiedNativeAgent(sourceAgent))
		throw new Error("native_pair_unavailable");
	const cwd = await realpath(workspace.worktreePath);
	const sourceEnv =
		(sourceAgent === "claude" || sourceAgent === "codex") &&
		input.sourceAccountSelection !== undefined
			? await chatSourceAccountEnv(sourceConfig, input.sourceAccountSelection)
			: await pinTargetProfile(
					sourceConfig,
					agentLaunchEnv(ctx.db, sourceConfig),
				);
	let sourceReference: string | null;
	let sourceRoot: string;
	if (sourceAgent === "claude" || sourceAgent === "codex") {
		const files =
			sourceAgent === "claude" ? claudeSessionFiles : codexSessionFiles;
		sourceReference = files.locate({
			sessionId: input.sourceSessionId,
			worktreePath: cwd,
			env: sourceEnv,
		});
		if (!sourceReference) throw new Error("source_unavailable");
		sourceRoot = dirname(sourceReference);
		const store = TRANSFER_AGENTS[sourceAgent].store;
		while (basename(sourceRoot) !== store && dirname(sourceRoot) !== sourceRoot)
			sourceRoot = dirname(sourceRoot);
		if (basename(sourceRoot) !== store)
			throw new Error("source_store_unavailable");
	} else {
		// Cursor keeps ACP chats apart from its CLI store, which is
		// the one the converter reads.
		if (sourceAgent === "cursor-agent" && !input.sourceExternal)
			await bridgeCursorSession({
				cwd: workspace.worktreePath,
				sessionId: input.sourceSessionId,
				from: "acp",
			});
		sourceRoot = await realpath(
			defaultNativeStore(sourceAgent, { ...process.env, ...sourceEnv }),
		);
		sourceReference = locatePeerSessionReference(
			sourceAgent,
			sourceRoot,
			input.sourceSessionId,
			cwd,
			workspace.worktreePath,
		);
	}
	return {
		workspace,
		sourceConfig,
		sourceAgent,
		cwd,
		sourceRoot,
		sourceReference,
	};
}

async function convertNative(
	lineage: LocalLineageStore,
	input: {
		transferId: string;
		workspaceId: string;
		cwd: string;
		signal: AbortSignal;
		source: {
			agent: LineageNode["agent"];
			sessionId: string;
			root: string;
			reference: string;
			configId: string;
			label: string;
			terminalId: string;
		};
		target: {
			config: ResolvedHostAgentConfig;
			env: Record<string, string>;
			root: string;
			terminalId: string | null;
		};
	},
) {
	const { cwd, signal, source, target } = input;
	const presetId = target.config.presetId;
	if (!isVerifiedNativeAgent(presetId))
		throw new Error("native_pair_unavailable");
	const result = await new TxcriptTransferProvider().transfer({
		signal,
		sourceAgent: source.agent,
		sourceSessionId: source.sessionId,
		sourceTerminalId: source.terminalId,
		sourceRoot: source.root,
		sourceReference: source.reference,
		targetAgent: presetId,
		targetRoot: target.root,
		cwd,
	});
	if (
		result.mode !== "native" ||
		(["claude", "codex", "opencode"].includes(presetId) &&
			hasHarnessSession({
				agentId: presetId,
				sessionId: result.targetSessionId,
				worktreePath: cwd,
				env: target.env,
			}) !== true)
	)
		throw new Error("target_session_unavailable");
	signal.throwIfAborted();
	const canonicalSourceRoot = await realpath(source.root);
	const sourceProfile = await sourceProfileOverride(
		source.agent,
		canonicalSourceRoot,
	);
	const edge = lineage.record({
		id: input.transferId,
		workspaceId: input.workspaceId,
		source: {
			agent: source.agent,
			sessionId: source.sessionId,
			storeRoot: canonicalSourceRoot,
			reference: await realpath(source.reference),
			cwd,
			configId: source.configId,
			label: source.label,
			profileOverride: sourceProfile,
			lastTerminalId: source.terminalId,
		},
		target: {
			agent: presetId,
			sessionId: result.targetSessionId,
			storeRoot: target.root,
			reference: await realpath(result.reference),
			cwd,
			configId: target.config.id,
			label: target.config.label,
			profileOverride:
				presetId === "claude" || presetId === "codex"
					? target.env[TRANSFER_AGENTS[presetId].profileKey] || null
					: null,
			lastTerminalId: target.terminalId,
		},
		warnings: result.warnings,
	});
	return { result, lineageNodeId: edge.targetNodeId };
}

const earlierInput = z.object({
	workspaceId: z.string().uuid(),
	sessionId: z.string().min(1),
});

/** The chat an imported one was converted from, if the host recorded it. */
function earlierSource(
	ctx: { db: HostDb; organizationId: string },
	input: z.infer<typeof earlierInput>,
) {
	const targets = ctx.db
		.select()
		.from(sessionLineageNodes)
		.where(
			and(
				eq(sessionLineageNodes.organizationId, ctx.organizationId),
				eq(sessionLineageNodes.workspaceId, input.workspaceId),
				eq(sessionLineageNodes.sessionId, input.sessionId),
			),
		)
		.all();
	for (const target of targets) {
		const edge = ctx.db
			.select()
			.from(sessionLineageEdges)
			.where(
				and(
					eq(sessionLineageEdges.organizationId, ctx.organizationId),
					eq(sessionLineageEdges.workspaceId, input.workspaceId),
					eq(sessionLineageEdges.targetNodeId, target.id),
				),
			)
			.get();
		const source = edge
			? new LocalLineageStore(ctx.db, ctx.organizationId).node(
					input.workspaceId,
					edge.sourceNodeId,
				)
			: undefined;
		if (source) return source;
	}
	return undefined;
}

function earlierHistoryPage(
	source: NonNullable<ReturnType<typeof earlierSource>>,
	before?: number,
) {
	return new TxcriptTransferProvider().history({
		sourceAgent: source.agent,
		sourceSessionId: source.sessionId,
		sourceRoot: source.storeRoot,
		sourceReference: source.reference,
		...(before !== undefined ? { before } : {}),
	});
}

const externalSessionsCache = createExternalSessionsCache<{
	sessions: Awaited<ReturnType<typeof listExternalSessions>>;
	unreadable: UnreadableStore[];
}>();

const externalSessionsInput = z
	.object({
		workspaceId: z.string().uuid().optional(),
		projectId: z.string().min(1).optional(),
		preview: z.boolean().optional(),
		refresh: z.boolean().optional(),
	})
	.refine((value) => value.workspaceId || value.projectId);

async function scanExternalSessions(
	ctx: Pick<HostServiceContext, "db">,
	input: z.infer<typeof externalSessionsInput>,
) {
	const workspace = input.workspaceId
		? ctx.db
				.select()
				.from(workspaces)
				.where(and(eq(workspaces.id, input.workspaceId), notTombstoned))
				.get()
		: undefined;
	const project =
		!input.workspaceId && input.projectId
			? ctx.db
					.select()
					.from(projects)
					.where(eq(projects.id, input.projectId))
					.get()
			: undefined;
	const root = workspace?.worktreePath ?? project?.repoPath;
	if (!root)
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "workspace_unavailable",
		});
	const cwd = await realpath(root);
	const [liveFolders, codexHomes, claudeProfiles] = await Promise.all([
		projectFolders(cwd),
		discoverCodexHomes(),
		discoverClaudeProfiles(),
	]);
	const removedRoots = await removedWorktreeRoots(
		ctx.db,
		workspace?.projectId ?? input.projectId,
	);
	const folders = [...liveFolders, ...removedRoots];
	const baseEnv = { ...process.env, CODEX_HOME: codexHomes[0]?.home };
	const scan = await externalSessionsCache(
		cwd,
		input.preview ?? true,
		input.refresh ?? false,
		async () => {
			const unreadable: UnreadableStore[] = [];
			const sessions = await listExternalSessions({
				cwd,
				folders,
				claudeProfiles: claudeProfiles.map((profile) => profile.configDir),
				codexHomes: codexHomes.slice(1).map((home) => home.home),
				baseEnv,
				run: runTxcriptCli(txcriptCliPath()),
				preview: input.preview ?? true,
				onUnreadable: (store) => unreadable.push(store),
			});
			return { sessions, unreadable };
		},
	).catch((error: Error) => {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: error.message,
		});
	});
	return { ...scan, cwd, folders, removedRoots, baseEnv };
}

export const sessionTransferRouter = router({
	context: protectedProcedure
		.input(
			z.object({
				workspaceId: z.string().uuid(),
				terminalId: z.string().uuid(),
			}),
		)
		.query(async ({ ctx, input }) => {
			const workspace = ctx.db
				.select()
				.from(workspaces)
				.where(and(eq(workspaces.id, input.workspaceId), notTombstoned))
				.get();
			if (!workspace)
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "workspace_unavailable",
				});
			const transcript = await transcriptSession({
				...input,
				db: ctx.db,
				eventBus: ctx.eventBus,
			});
			if ("error" in transcript) throw toTerminalSessionError(transcript);
			const binding = ctx.terminalAgentStore.get(input.terminalId);
			const config =
				binding &&
				resolveHostAgentConfig(ctx.db, binding.definitionId ?? binding.agentId);
			return new ContextTransferProvider().transfer({
				cwd: workspace.worktreePath,
				transcript: transcript.text ?? "",
				sourceTerminalId: input.terminalId,
				sourceAgentLabel: config?.label ?? binding?.agentId,
			});
		}),
	capabilities: protectedProcedure.query(async () => {
		const engine = await new TxcriptTransferProvider().capabilities();
		return {
			lineageAvailable: true,
			nativeAvailable: engine !== null,
			engineVersion: engine?.engineVersion ?? null,
			adapters: Object.entries(TRANSFER_AGENTS).map(([agent, value]) => ({
				agent,
				harness: value.harness,
				verified: engine?.verifiedAdapters.includes(value.harness) ?? false,
			})),
		};
	}),
	prepare: protectedProcedure
		.input(inputSchema)
		.mutation(async ({ ctx, input }) => {
			const key = `${ctx.organizationId}:${input.transferId}`;
			let prepared: Prepared;
			try {
				prepared = await jobs.run(
					key,
					JSON.stringify(input),
					async (signal) => {
						const lineage = new LocalLineageStore(ctx.db, ctx.organizationId);
						if (lineage.edge(input.workspaceId, input.transferId))
							throw new Error("transfer_already_recorded");
						const workspace = ctx.db
							.select()
							.from(workspaces)
							.where(and(eq(workspaces.id, input.workspaceId), notTombstoned))
							.get();
						const binding =
							ctx.terminalAgentStore.get(input.terminalId) ??
							getTerminalAgentBinding(ctx.db, input.terminalId);
						const bound = terminalHarnessSession(ctx.db, input.terminalId);
						const config = resolveHostAgentConfig(ctx.db, input.targetConfigId);
						if (
							!workspace ||
							!binding ||
							binding.workspaceId !== input.workspaceId ||
							!binding.agentSessionId ||
							!bound ||
							!config
						)
							throw new Error("session_unavailable");
						if (
							!binding.endedAt &&
							!["Attached", "Stop", "Failed"].includes(binding.lastEventType)
						)
							throw new Error("source_busy");
						if (
							!isVerifiedNativeAgent(binding.agentId) ||
							!isVerifiedNativeAgent(config.presetId) ||
							binding.agentId === config.presetId ||
							!config.resumeArgs.length
						)
							throw new Error("native_pair_unavailable");
						const launchEnv = agentLaunchEnv(ctx.db, config);
						// Absolute CLI commands bypass Superset's identity wrapper. Cursor
						// hooks use this native CLI marker to distinguish it from the IDE.
						const env = await pinTargetProfile(config, launchEnv);
						const targetRoot = await targetNativeStore(config.presetId, {
							...process.env,
							...env,
						});
						const sourceEnv = { ...bound.ref.env };
						const sourceNode = lineage.findSession(
							input.workspaceId,
							binding.agentId,
							binding.agentSessionId,
							input.terminalId,
						);
						const { agentId, agentSessionId } = binding;
						const sourceConfig = resolveHostAgentConfig(
							ctx.db,
							sourceNode?.configId ??
								terminalLaunchConfigId(
									input.workspaceId,
									input.terminalId,
									binding.agentId,
								) ??
								binding.definitionId ??
								binding.agentId,
						);
						if (!sourceConfig) throw new Error("source_config_unavailable");
						if (
							binding.account?.directory &&
							(binding.agentId === "claude" || binding.agentId === "codex")
						) {
							sourceEnv[TRANSFER_AGENTS[binding.agentId].profileKey] =
								binding.account.directory;
						}
						if (
							sourceNode &&
							(binding.agentId === "claude" || binding.agentId === "codex")
						)
							sourceEnv[TRANSFER_AGENTS[binding.agentId].profileKey] =
								sourceNode.profileOverride ?? "";
						const { result, lineageNodeId, terminalCwd } =
							await inNativeSourceFolder(
								ctx.db,
								workspace,
								async ({ cwd, path }) => {
									let sourceReference: string | null;
									let sourceRoot: string;
									if (agentId === "claude" || agentId === "codex") {
										const files =
											agentId === "claude"
												? claudeSessionFiles
												: codexSessionFiles;
										const reported =
											sourceNode?.reference ?? bound.ref.reportedPath;
										sourceReference =
											reported && isTrustedTranscriptPath(reported)
												? reported
												: files.locate({
														sessionId: agentSessionId,
														worktreePath: cwd,
														env: sourceEnv,
													});
										if (!sourceReference) throw new Error("source_unavailable");
										sourceRoot = dirname(sourceReference);
										const store = TRANSFER_AGENTS[agentId].store;
										while (
											basename(sourceRoot) !== store &&
											dirname(sourceRoot) !== sourceRoot
										)
											sourceRoot = dirname(sourceRoot);
										if (basename(sourceRoot) !== store)
											throw new Error("source_store_unavailable");
									} else {
										sourceRoot = await realpath(
											defaultNativeStore(agentId, {
												...process.env,
												...sourceEnv,
											}),
										);
										sourceReference = locatePeerSessionReference(
											agentId,
											sourceRoot,
											agentSessionId,
											cwd,
											path,
										);
									}
									const { result, lineageNodeId } = await convertNative(
										lineage,
										{
											transferId: input.transferId,
											workspaceId: input.workspaceId,
											cwd,
											signal,
											source: {
												agent: agentId,
												sessionId: agentSessionId,
												root: sourceRoot,
												reference: sourceReference,
												configId: sourceConfig.id,
												label: sourceConfig.label,
												terminalId: input.terminalId,
											},
											target: {
												config,
												env,
												root: targetRoot,
												terminalId: null,
											},
										},
									);
									return { result, lineageNodeId, terminalCwd: path };
								},
							);
						return {
							result,
							lineageNodeId,
							launch: {
								workspaceId: input.workspaceId,
								agent: config.id,
								prompt: "",
								resumeSessionId: result.targetSessionId,
								terminalCwd,
								launchSnapshot: { config, env },
							},
						};
					},
				);
			} catch (error) {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						error instanceof Error && /^[a-z_]{1,64}$/.test(error.message)
							? error.message
							: "native_transfer_failed",
				});
			}
			if (!prepared.result)
				throw new TRPCError({
					code: "CONFLICT",
					message: "transfer_id_conflict",
				});
			return { transferId: input.transferId, ...prepared.result };
		}),
	prepareFromChat: protectedProcedure
		.input(
			z.object({
				workspaceId: z.string().uuid(),
				transferId: z.string().uuid(),
				sourceTerminalId: z.string().uuid(),
				sourceConfigId: z.string().min(1),
				sourceSessionId: z.string().min(1).max(128),
				sourceAccountSelection: z.string().min(1).nullable().optional(),
				targetConfigId: z.string().min(1),
				targetAccountSelection: z.string().min(1).nullable().optional(),
				targetTerminalId: z.string().uuid(),
				/** A session started outside Superset, so never opened as a chat. */
				sourceExternal: z.boolean().optional(),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			try {
				const result = await chatJobs.run(
					`${ctx.organizationId}:${input.transferId}`,
					JSON.stringify(input),
					async (signal) => {
						const lineage = new LocalLineageStore(ctx.db, ctx.organizationId);
						if (lineage.edge(input.workspaceId, input.transferId))
							throw new Error("transfer_already_recorded");
						const config = resolveHostAgentConfig(ctx.db, input.targetConfigId);
						const sourcePreset = resolveHostAgentConfig(
							ctx.db,
							input.sourceConfigId,
						)?.presetId;
						if (!config) throw new Error("session_unavailable");
						if (
							!isVerifiedNativeAgent(config.presetId) ||
							sourcePreset === config.presetId ||
							!config.resumeArgs.length
						)
							throw new Error("native_pair_unavailable");
						const {
							workspace,
							sourceConfig,
							sourceAgent,
							cwd,
							sourceRoot,
							sourceReference,
						} = await resolveChatSource(ctx, input);
						const env = await pinTargetProfile(
							config,
							agentLaunchEnv(ctx.db, config),
							input.targetAccountSelection,
						);
						const targetRoot = await targetNativeStore(config.presetId, {
							...process.env,
							...env,
						});
						const { result } = await convertNative(lineage, {
							transferId: input.transferId,
							workspaceId: input.workspaceId,
							cwd,
							signal,
							source: {
								agent: sourceAgent,
								sessionId: input.sourceSessionId,
								root: sourceRoot,
								reference: sourceReference,
								configId: sourceConfig.id,
								label: sourceConfig.label,
								terminalId: input.sourceTerminalId,
							},
							target: {
								config,
								env,
								root: targetRoot,
								terminalId: input.targetTerminalId,
							},
						});
						if (config.presetId === "cursor-agent")
							await bridgeCursorSession({
								cwd: workspace.worktreePath,
								sessionId: result.targetSessionId,
								from: "cli",
							});
						return result;
					},
				);
				return { transferId: input.transferId, ...result };
			} catch (error) {
				console.warn("[session-transfer] native transfer failed", error);
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						error instanceof Error && /^[a-z_]{1,64}$/.test(error.message)
							? error.message
							: "native_transfer_failed",
				});
			}
		}),
	lineage: protectedProcedure
		.input(
			z.object({
				workspaceId: z.string().uuid(),
				limit: z.number().int().min(1).max(100).optional(),
				cursor: z
					.object({ createdAt: z.number().int(), id: z.string().uuid() })
					.optional(),
			}),
		)
		.query(({ ctx, input }) =>
			new LocalLineageStore(ctx.db, ctx.organizationId).list(
				input.workspaceId,
				input.limit ?? 50,
				input.cursor,
			),
		),
	hasEarlierMessages: protectedProcedure
		.input(earlierInput)
		.query(async ({ ctx, input }) => {
			const source = earlierSource(ctx, input);
			if (!source) return false;
			// A failed read still offers the button, so the user can retry it.
			return earlierHistoryPage(source)
				.then((page) => page.messages.length > 0)
				.catch(() => true);
		}),
	earlierMessages: protectedProcedure
		.input(
			earlierInput.extend({
				before: z.number().int().nonnegative().optional(),
			}),
		)
		.query(async ({ ctx, input }) => {
			const source = earlierSource(ctx, input);
			if (!source) return null;
			return earlierHistoryPage(source, input.before).catch((error: Error) => {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: error.message,
				});
			});
		}),
	prepareContextFromChat: protectedProcedure
		.input(
			z.object({
				workspaceId: z.string().uuid(),
				sourceTerminalId: z.string().uuid(),
				sourceConfigId: z.string().min(1),
				sourceSessionId: z.string().min(1).max(128),
				sourceAccountSelection: z.string().min(1).nullable().optional(),
				sourceExternal: z.boolean().optional(),
				/** Sizes the history budget when its context window is known. */
				targetModelId: z.string().max(200).nullable().optional(),
				targetConfigId: z.string().min(1).optional(),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			try {
				const source = await resolveChatSource(ctx, input);
				const history = await readHandoffHistory((before) =>
					new TxcriptTransferProvider().history({
						sourceAgent: source.sourceAgent,
						sourceSessionId: input.sourceSessionId,
						sourceRoot: source.sourceRoot,
						sourceReference: source.sourceReference,
						all: true,
						...(before !== undefined ? { before } : {}),
					}),
				);
				const storeRoot = await realpath(source.sourceRoot);
				const node = new LocalLineageStore(
					ctx.db,
					ctx.organizationId,
				).ensureNode(input.workspaceId, {
					agent: source.sourceAgent,
					sessionId: input.sourceSessionId,
					storeRoot,
					reference: await realpath(source.sourceReference),
					cwd: source.cwd,
					configId: source.sourceConfig.id,
					label: source.sourceConfig.label,
					profileOverride: await sourceProfileOverride(
						source.sourceAgent,
						storeRoot,
					),
					lastTerminalId: input.sourceTerminalId,
				});
				const selection = selectHandoffHistory({
					messages: history.messages,
					budget: contextHandoffBudget(targetContextWindow(ctx, input)),
					agentLabel: source.sourceConfig.label,
					omittedUnknown: history.omittedUnknown,
					recovery: { workspaceId: input.workspaceId, sourceNodeId: node.id },
				});
				if (selection.included === 0) throw new Error("context_unavailable");
				return {
					prompt: buildContextHandoffPrompt({
						history: selection.text,
						sourceAgentLabel: source.sourceConfig.label,
					}),
					included: selection.included,
					omitted: selection.omitted,
					omittedUnknown: selection.omittedUnknown,
					cut: selection.cut,
				};
			} catch (error) {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						error instanceof Error && /^[a-z_]{1,64}$/.test(error.message)
							? error.message
							: "context_transfer_failed",
				});
			}
		}),
	/** Read-only pages of a session a context handoff came from. */
	handoffHistory: protectedProcedure
		.input(
			z.object({
				workspaceId: z.string().uuid(),
				sourceNodeId: z.string().uuid(),
				before: z.number().int().nonnegative().optional(),
			}),
		)
		.query(({ ctx, input }) => {
			const provider = new TxcriptTransferProvider();
			return readHandoffSourcePage({
				...input,
				lineage: new LocalLineageStore(ctx.db, ctx.organizationId),
				history: (request) => provider.history(request),
			}).catch((error: Error) => {
				throw new TRPCError({
					code:
						error.message === "handoff_source_unavailable"
							? "NOT_FOUND"
							: "PRECONDITION_FAILED",
					message: /^[a-z_]{1,64}$/.test(error.message)
						? error.message
						: "handoff_history_unavailable",
				});
			});
		}),
	externalSessions: protectedProcedure
		.input(externalSessionsInput)
		.query(async ({ ctx, input }) => {
			const { sessions, cwd, folders, removedRoots, baseEnv } =
				await scanExternalSessions(ctx, input);
			const known = new Set<string>();
			const lineageItems = input.workspaceId
				? new LocalLineageStore(ctx.db, ctx.organizationId).list(
						input.workspaceId,
						100,
					).items
				: [];
			for (const edge of lineageItems)
				for (const node of [edge.source, edge.target])
					known.add(`${node.agent}:${node.storeRoot}:${node.sessionId}`);
			const workspaceByFolder = new Map<string, string>();
			for (const row of ctx.db
				.select({ id: workspaces.id, path: workspaces.worktreePath })
				.from(workspaces)
				.where(notTombstoned)
				.all()) {
				const path = await realpath(row.path).catch(() => null);
				if (path && folders.includes(path) && !workspaceByFolder.has(path))
					workspaceByFolder.set(path, row.id);
			}
			if (input.workspaceId) workspaceByFolder.set(cwd, input.workspaceId);
			const active = new Map<string, string>();
			for (const workspaceId of new Set(workspaceByFolder.values())) {
				for (const binding of ctx.terminalAgentStore.listByWorkspace(
					workspaceId,
				)) {
					if (
						!binding.agentSessionId ||
						binding.endedAt ||
						!isVerifiedNativeAgent(binding.agentId)
					)
						continue;
					const managed =
						binding.agentId === "claude" || binding.agentId === "codex";
					if (managed && !binding.account) continue;
					const store = await externalSessionStore(
						binding.agentId,
						binding.account?.selection ?? null,
						baseEnv,
					);
					const key = `${binding.agentId}:${store}:${binding.agentSessionId}`;
					active.set(key, binding.terminalId);
					known.add(key);
				}
			}
			return sessions.map((session) => {
				const folder = sessionFolder(
					folderOf(session.cwd, folders) ?? cwd,
					session.cwd,
					removedRoots,
				);
				return {
					...session,
					folder,
					workspaceId: workspaceByFolder.get(folder) ?? null,
					inProjectRoot: folder === cwd,
					inSuperset: known.has(
						`${session.agent}:${session.storeRoot}:${session.sessionId}`,
					),
					terminalId:
						active.get(
							`${session.agent}:${session.storeRoot}:${session.sessionId}`,
						) ?? null,
				};
			});
		}),
	/** Stores the last scan could not list; it answers from that scan. */
	externalSessionProblems: protectedProcedure
		.input(externalSessionsInput)
		.query(
			async ({ ctx, input }) =>
				(await scanExternalSessions(ctx, input)).unreadable,
		),
	bringClaudeChat: protectedProcedure
		.input(
			z.object({
				workspaceId: z.string().uuid(),
				sessionId: z.string().uuid(),
				accountSelection: z.string().nullable(),
				sourceCwd: z.string().min(1),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			const workspace = ctx.db
				.select()
				.from(workspaces)
				.where(and(eq(workspaces.id, input.workspaceId), notTombstoned))
				.get();
			const options = await agentAccountOptions("claude");
			if (
				!workspace ||
				!options.some((option) => option.selection === input.accountSelection)
			)
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "session_unavailable",
				});
			await copyClaudeSessionToFolder({
				sessionId: input.sessionId,
				configDir: input.accountSelection ?? join(homedir(), ".claude"),
				fromCwd: input.sourceCwd,
				toCwd: await realpath(workspace.worktreePath),
			});
			return { sessionId: input.sessionId };
		}),
	chatProvenance: protectedProcedure
		.input(
			z.object({
				workspaceId: z.string().uuid(),
				agent: z.string().min(1),
				sessionId: z.string().min(1),
			}),
		)
		.query(({ ctx, input }) =>
			chatProvenance(
				new LocalLineageStore(ctx.db, ctx.organizationId),
				input.workspaceId,
				input,
			),
		),
	prepareResume: protectedProcedure
		.input(
			z.object({
				workspaceId: z.string().uuid(),
				nodeId: z.string().uuid(),
				transferId: z.string().uuid(),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			try {
				const prepared = await jobs.run(
					`${ctx.organizationId}:${input.transferId}`,
					JSON.stringify({ resume: input }),
					async () => {
						const lineage = new LocalLineageStore(ctx.db, ctx.organizationId);
						const node = lineage.node(input.workspaceId, input.nodeId);
						const workspace = ctx.db
							.select()
							.from(workspaces)
							.where(and(eq(workspaces.id, input.workspaceId), notTombstoned))
							.get();
						if (!node || !workspace)
							throw new Error("lineage_session_unavailable");
						const launch = await lineageResumeLaunch(
							ctx.db,
							node,
							await requireNativeWorkspaceFolder(ctx.db, workspace, node.cwd),
						);
						return { launch, lineageNodeId: node.id };
					},
				);
				return {
					transferId: input.transferId,
					configId: prepared.launch.agent,
				};
			} catch {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: "lineage_resume_unavailable",
				});
			}
		}),
	cancel: protectedProcedure
		.input(z.object({ transferId: z.string().uuid() }))
		.mutation(({ ctx, input }) => {
			jobs.cancel(`${ctx.organizationId}:${input.transferId}`);
			chatJobs.cancel(`${ctx.organizationId}:${input.transferId}`);
			return { cancelled: true };
		}),
	launch: protectedProcedure
		.input(
			z.object({
				transferId: z.string().uuid(),
				workspaceId: z.string().uuid(),
				colors: terminalColorsSchema.optional(),
			}),
		)
		.mutation(async ({ ctx, input }) => {
			const pending = jobs.get(`${ctx.organizationId}:${input.transferId}`);
			if (!pending)
				throw new TRPCError({ code: "NOT_FOUND", message: "transfer_expired" });
			const job = await pending;
			if (job.launch.workspaceId !== input.workspaceId)
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "transfer_workspace_mismatch",
				});
			const workspace = ctx.db
				.select({ id: workspaces.id, worktreePath: workspaces.worktreePath })
				.from(workspaces)
				.where(and(eq(workspaces.id, input.workspaceId), notTombstoned))
				.get();
			if (!workspace)
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "workspace_unavailable",
				});
			if (!job.launchPromise) {
				const nodeKey = `${ctx.organizationId}:${job.lineageNodeId ?? input.transferId}`;
				let launched = nodeLaunches.get(nodeKey);
				if (!launched) {
					const node = job.lineageNodeId
						? new LocalLineageStore(ctx.db, ctx.organizationId).node(
								input.workspaceId,
								job.lineageNodeId,
							)
						: undefined;
					const existing = node?.lastTerminalId
						? ctx.terminalAgentStore
								.listByWorkspace(input.workspaceId)
								.find(
									(binding) =>
										binding.terminalId === node.lastTerminalId &&
										binding.agentId === node.agent &&
										binding.agentSessionId === node.sessionId &&
										!binding.endedAt,
								)
						: undefined;
					launched = existing
						? Promise.resolve<AgentRunResult>({
								kind: "terminal",
								sessionId: existing.terminalId,
								label: job.launch.launchSnapshot?.config.label ?? "",
							})
						: (async () => {
								const terminalCwd = node
									? await requireNativeWorkspaceFolder(
											ctx.db,
											workspace,
											node.cwd,
										)
									: job.launch.terminalCwd;
								return runAgentInWorkspace(ctx, {
									...job.launch,
									terminalCwd,
									colors: input.colors,
								});
							})();
					nodeLaunches.set(nodeKey, launched);
					const current = launched;
					void launched
						.finally(() => {
							if (nodeLaunches.get(nodeKey) === current)
								nodeLaunches.delete(nodeKey);
						})
						.catch(() => {});
				}
				job.launchPromise = launched.then(
					(result) => {
						if (job.lineageNodeId) {
							try {
								new LocalLineageStore(ctx.db, ctx.organizationId).setTerminal(
									input.workspaceId,
									job.lineageNodeId,
									result.sessionId,
								);
							} catch {
								console.error(
									"[session-transfer] Could not update the lineage terminal reference",
								);
							}
						}
						return result;
					},
					(error) => {
						job.launchPromise = undefined;
						throw error;
					},
				);
			}
			return job.launchPromise;
		}),
});
