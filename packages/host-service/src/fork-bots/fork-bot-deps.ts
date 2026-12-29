import type { ForkFlowAgent } from "@superset/shared/fork-integrations";
import type { ForkBotChatCtx, ForkBotChatMode } from "./fork-bot-chat";
import type { ForkBotProject } from "./fork-bot-prompts";
import type { ForkBotCtx, ForkBotEventRow, ForkBotRow } from "./fork-bot-store";

export type ForkBotEngineCtx = ForkBotCtx & ForkBotChatCtx;

export interface ForkBotDeps {
	now: () => number;
	stopped: () => boolean;
	/** When this host started: chats need a moment to start again after it. */
	startedAt: number;
	/** The folder of the bot, made when it is not there. */
	home: (bot: ForkBotRow) => Promise<{ workspaceId: string }>;
	/** Stops what runs in the folder of a deleted bot and puts it away. */
	leave: (workspaceId: string) => Promise<void>;
	keepMemory: (bot: ForkBotRow) => void;
	project: (id: string) => ForkBotProject | null;
	/** What an event points to, such as the text of an issue. */
	details: (event: ForkBotEventRow) => Promise<string>;
	launch: (input: {
		bot: ForkBotRow;
		projectId?: string;
		manual?: boolean;
		workspaceId: string;
		agent: ForkFlowAgent;
		prompt: string;
		/** The permission mode of the chat that this one replaces. */
		mode?: ForkBotChatMode | null;
	}) => Promise<{ sessionId: string; terminalId: string }>;
	/** Makes the workspace of an agent that works for a bot. */
	workspace: (input: {
		id: string;
		projectId: string;
		name: string;
		branch: string;
		tags: string[];
		/** Runs the setup script of the project, with the permissions of the user. */
		runSetup: boolean;
	}) => Promise<{ id: string; branch: string }>;
}
