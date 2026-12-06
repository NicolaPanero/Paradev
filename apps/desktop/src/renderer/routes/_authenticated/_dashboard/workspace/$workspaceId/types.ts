import type { UserContent } from "@superset/chat/protocol";
import type { WorkspaceStore } from "@superset/panes";
import type { AgentIdentityId } from "@superset/shared/agent-catalog";
import type { CloudAgentLaunchSurface } from "@superset/shared/cloud-agent-launch";
import type { ForkPullRequestIdentity } from "renderer/lib/fork-pull-request-ref";
import type { StoreApi } from "zustand/vanilla";
import type { ForkTaskPaneData } from "./utils/forkTaskPane";
export interface FilePosition {
	line: number;
	column?: number;
}

export type OpenFile = (
	path: string,
	openInNewTab?: boolean,
	position?: FilePosition,
) => void;

export interface FilePaneData {
	pendingPosition?: FilePosition;
	filePath: string;
	mode: "editor" | "diff" | "preview";
	language?: string;
	viewId?: string;
	forceViewId?: string;
}

export interface TerminalPaneData {
	terminalId: string;
	/**
	 * Pane was inserted optimistically; the WS attach creates the session
	 * (`create=1`) instead of a pre-awaited HTTP mutation, which starves under
	 * Chromium's 6-per-origin socket pool. Safe to persist: the host only
	 * honors it when no session row exists at all, so a stale flag can't
	 * clobber a live or exited session.
	 */
	createOnAttach?: boolean;
	/**
	 * Which surface an agent terminal shows. Only one of the two runs at a time:
	 * on "acp" the pty is stopped and the chat drives the agent session; going
	 * back to "cli" stops the chat and relaunches the agent on its resume args.
	 * Absent means the terminal, as it always was.
	 */
	agentSurface?: "cli" | "acp";
	/** chat-runtime session the ACP surface resumed this agent into. */
	acpSessionId?: string | null;
	acpAgentConfigId?: string;
	acpAccountSelection?: string | null;
	/**
	 * Captured before the pty is stopped, because the terminal row and its agent
	 * binding go with it — and they are what the trip back needs. A pane opened
	 * straight onto the chat has no session yet: the agent reports one on its
	 * first turn, and until then there is nothing to resume on either surface.
	 */
	agent?: {
		id: string;
		sessionId?: string;
	};
	/** First message for a chat opened from the launcher, sent once. */
	pendingPrompt?: string;
	pendingAttachments?: Array<{
		attachmentId: string;
		name: string;
		mimeType: string;
	}>;
	chatModelId?: string;
	/** A model picked from the curated catalog, whose id the agent may not share. */
	chatModelLabel?: string;
	chatModeId?: string;
	chatTitle?: string;
	cliTitle?: string;
}

export interface BrowserPaneData {
	url: string;
	pageTitle?: string;
	faviconUrl?: string | null;
}

export interface DevtoolsPaneData {
	targetPaneId: string;
	targetTitle: string;
}

export type DiffFocusSide = "deletions" | "additions";

/** Narrows the pane to the files one chat turn changed. */
export interface DiffPaneFilter {
	/** Repo-relative paths; every other file is hidden. Absent, every file in `range` shows. */
	paths?: string[];
	/** Commits to diff instead of the workspace's scope. */
	range?: { fromHash: string; toHash: string };
}

export interface DiffPaneData {
	path: string;
	changeKey?: string;
	/** Extra project folder the diff belongs to; absent means the main repo. */
	repoKey?: string;
	collapsedFiles: string[];
	/** Line to scroll to within `path`. `focusTick` bumps on each navigation
	 *  request so it can take precedence over an older cached scroll state. */
	focusLine?: number;
	focusSide?: DiffFocusSide;
	focusTick?: number;
	filter?: DiffPaneFilter;
}

export interface CommentPaneData {
	commentId: string;
	authorLogin: string;
	avatarUrl?: string;
	body: string;
	url?: string;
	path?: string;
	line?: number;
}

export interface PullRequestPaneData extends ForkPullRequestIdentity {
	repoFullName: string;
	number: number;
}

export interface PagePaneData {
	slug: string;
	pageId?: string;
	title?: string;
}

/** Persisted in saved layouts; the value predates terminal launches. */
export const PENDING_CLOUD_LAUNCH_PANE_KIND = "pending-cloud-chat";

export interface PendingCloudLaunchPaneData {
	draftId: string;
	agentId: string;
	/** Absent on panes saved before terminal launches had one, which were all chat. */
	surface?: CloudAgentLaunchSurface;
	/** The id the box launches the agent under; the pane opens whatever starts with it. */
	terminalId?: string;
	/** What the user typed; shown until the box's transcript has it. */
	launchPrompt?: string;
	queuedPrompts?: UserContent[][];
	chatModelId?: string;
	chatEffortId?: string;
	chatModeId?: string;
}

export interface ChatPaneData {
	agentLabel?: string;
	acpAgentConfigId?: string;
	acpAccountSelection?: string | null;
	terminalId: string;
	/** Set on a pane opened onto a chat that is still moving to this host. */
	awaitingMove?: boolean;
	draftId?: string;
	sessionId: string | null;
	agent?: {
		id: string;
		sessionId?: string;
	};
	pendingPrompt?: string;
	pendingAttachments?: Array<{
		attachmentId: string;
		name: string;
		mimeType: string;
	}>;
	queuedPrompts?: UserContent[][];
	launchPrompt?: string;
	chatModelId?: string;
	chatEffortId?: string;
	chatModeId?: string;
	chatTitle?: string;
	/** A Paradev agent's session: the pane reads it from the agent session store, not the host. */
	agentSession?: { id: string; agentName: string };
}

export interface DesktopPaneData {
	kind: "desktop";
}

export interface MobilePaneData {
	kind: "mobile";
}

export interface FilesPaneData {
	kind: "files";
}

export interface ChangesListPaneData {
	kind: "changes-list";
}

export interface ReviewPaneData {
	kind: "review";
}

export interface PagesListPaneData {
	kind: "pages-list";
	page?: PagePaneData;
}

export const NEW_TAB_PANE_KIND = "new-tab";

export interface NewTabPaneData {
	kind: typeof NEW_TAB_PANE_KIND;
}

/**
 * Pointer to one subagent's transcript. The transcript itself is fetched
 * from the host on every read; only this pointer is persisted.
 */
export const SUBAGENT_PANE_KIND = "subagent";

export interface SubagentPaneData {
	terminalId: string;
	subagentId: string;
	agentId: AgentIdentityId;
	agentType?: string;
}

export type WorkspaceSearchKey =
	| "importChat"
	| "resumeChat"
	| "sessionId"
	| "terminalId"
	| "focusRequestId"
	| "subagentTerminalId"
	| "subagentId"
	| "subagentAgentId"
	| "subagentType"
	| "openUrl"
	| "openUrlTarget"
	| "openUrlRequestId";

/**
 * Drops the search params a deep link arrived with, once the hook that owns
 * them has acted. Router history is persisted with its search params and
 * replayed at boot, so a link left in the URL fires again on every relaunch
 * and on every Back onto that entry.
 */
export type ConsumeSearch = (keys: WorkspaceSearchKey[]) => void;

export interface PaneTarget {
	store: StoreApi<WorkspaceStore<PaneViewerData>>;
	reveal: () => void;
}

export type PaneViewerData =
	| FilePaneData
	| TerminalPaneData
	| ChatPaneData
	| PendingCloudLaunchPaneData
	| BrowserPaneData
	| DevtoolsPaneData
	| DiffPaneData
	| CommentPaneData
	| PullRequestPaneData
	| PagePaneData
	| DesktopPaneData
	| MobilePaneData
	| FilesPaneData
	| ChangesListPaneData
	| ReviewPaneData
	| PagesListPaneData
	| NewTabPaneData
	| SubagentPaneData
	| ForkTaskPaneData;
