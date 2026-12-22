import { router } from "../index";
import { agentJobsRouter } from "./agent-jobs";
import { agentRouterRouter } from "./agent-router";
import { agentToolingRouter } from "./agent-tooling";
import { agentsRouter } from "./agents";
import { attachmentsRouter } from "./attachments";
import { browserRouter } from "./browser/browser";
import { configRouter } from "./config";
import { filesystemRouter } from "./filesystem";
import { forkAttachmentsRouter } from "./fork-attachments";
import { forkHostManageRouter } from "./fork-host-manage/fork-host-manage";
import { forkAgentCliRouter } from "./fork-integrations/fork-agent-cli-updates";
import {
	forkConnectionsRouter,
	forkScmRouter,
	forkTasksRouter,
} from "./fork-integrations/fork-integrations";
import { forkMcpRouter } from "./fork-mcp";
import { forkWorktreeCleanupRouter } from "./fork-worktree-cleanup/fork-worktree-cleanup";
import { gitRouter } from "./git";
import { githubRouter } from "./github";
import { healthRouter } from "./health";
import { hostRouter } from "./host";
import { issuesRouter } from "./issues";
import { linkPreviewRouter } from "./link-preview";
import { mobileRouter } from "./mobile";
import { notificationsRouter } from "./notifications";
import { pageWatchRouter } from "./page-watch";
import { panesRouter } from "./panes";
import { portsRouter } from "./ports";
import { projectRouter } from "./project";
import { projectFoldersRouter } from "./project-folders";
import { pullRequestsRouter } from "./pull-requests";
import { sandboxRouter } from "./sandbox";
import { sessionTransferRouter } from "./session-transfer";
import { sessionsRouter } from "./sessions";
import { settingsRouter } from "./settings";
import { systemRouter } from "./system";
import { tagFoldersRouter } from "./tag-folders";
import { teleportRouter } from "./teleport";
import { terminalRouter } from "./terminal";
import { terminalAgentsRouter } from "./terminal-agents";
import { usageRouter } from "./usage";
import { workspaceRouter } from "./workspace";
import { workspaceCleanupRouter } from "./workspace-cleanup";
import { workspaceCreationRouter } from "./workspace-creation";
import { workspacesRouter } from "./workspaces";

export const appRouter = router({
	forkAgentCli: forkAgentCliRouter,
	forkAttachments: forkAttachmentsRouter,
	forkConnections: forkConnectionsRouter,
	forkMcp: forkMcpRouter,
	forkHostManage: forkHostManageRouter,
	forkWorktreeCleanup: forkWorktreeCleanupRouter,
	forkScm: forkScmRouter,
	forkTasks: forkTasksRouter,
	agents: agentsRouter,
	agentJobs: agentJobsRouter,
	agentRouter: agentRouterRouter,
	sessions: sessionsRouter,
	agentTooling: agentToolingRouter,
	attachments: attachmentsRouter,
	browser: browserRouter,
	health: healthRouter,
	host: hostRouter,
	config: configRouter,
	filesystem: filesystemRouter,
	git: gitRouter,
	github: githubRouter,
	issues: issuesRouter,
	linkPreview: linkPreviewRouter,
	mobile: mobileRouter,
	notifications: notificationsRouter,
	pullRequests: pullRequestsRouter,
	project: projectRouter,
	projectFolders: projectFoldersRouter,
	tagFolders: tagFoldersRouter,
	pageWatch: pageWatchRouter,
	panes: panesRouter,
	ports: portsRouter,
	sandbox: sandboxRouter,
	settings: settingsRouter,
	sessionTransfer: sessionTransferRouter,
	system: systemRouter,
	teleport: teleportRouter,
	terminal: terminalRouter,
	terminalAgents: terminalAgentsRouter,
	usage: usageRouter,
	workspace: workspaceRouter,
	workspaces: workspacesRouter,
	workspaceCleanup: workspaceCleanupRouter,
	workspaceCreation: workspaceCreationRouter,
});

export type AppRouter = typeof appRouter;
