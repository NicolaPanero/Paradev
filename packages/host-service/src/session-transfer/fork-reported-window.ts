import {
	type ChatDb,
	chatJournal,
	chatSelections,
	chatSessionsLocal,
} from "@superset/chat-runtime";
import { and, desc, eq, like } from "drizzle-orm";
import { acpHarnessForPreset } from "../chat-v3/acpCatalogue";
import {
	chatLaunchPresetId,
	resolveHostAgentConfig,
} from "../terminal-agents/agent-config";
import type { HostServiceContext } from "../types";
import { modelContextWindow } from "./fork-context-handoff";

const RECENT_CHATS = 40;

interface SessionEvent {
	session?: {
		modelId?: string;
		configOptions?: { category?: string; currentValue?: unknown }[];
		contextUsage?: { size?: number };
	};
}

function readSessionEvent(json: string): SessionEvent["session"] {
	try {
		return (JSON.parse(json) as SessionEvent).session;
	} catch {
		return undefined;
	}
}

/**
 * The context window the agent last reported for this model, in tokens. Without
 * a model, the remembered pick for the harness counts, then its newest chat.
 */
export function reportedContextWindow(
	db: ChatDb,
	harness: string,
	modelId: string | null | undefined,
): number | undefined {
	const wanted =
		modelId ??
		db
			.select({ value: chatSelections.value })
			.from(chatSelections)
			.where(
				and(
					eq(chatSelections.harness, harness),
					eq(chatSelections.category, "model"),
				),
			)
			.get()?.value;
	const chats = db
		.select({
			sessionId: chatSessionsLocal.sessionId,
			epoch: chatSessionsLocal.epoch,
		})
		.from(chatSessionsLocal)
		.where(eq(chatSessionsLocal.harness, harness))
		.orderBy(desc(chatSessionsLocal.updatedAt))
		.limit(RECENT_CHATS)
		.all();
	for (const chat of chats) {
		const row = db
			.select({ eventJson: chatJournal.eventJson })
			.from(chatJournal)
			.where(
				and(
					eq(chatJournal.sessionId, chat.sessionId),
					eq(chatJournal.epoch, chat.epoch),
					like(chatJournal.eventJson, '{"type":"session"%'),
				),
			)
			.orderBy(desc(chatJournal.seq))
			.limit(1)
			.get();
		const session = row && readSessionEvent(row.eventJson);
		const size = session?.contextUsage?.size;
		if (!session || !size || size <= 0) continue;
		const model =
			session.configOptions?.find((option) => option.category === "model")
				?.currentValue ?? session.modelId;
		if (!wanted || model === wanted) return size;
	}
	return undefined;
}

export function targetContextWindow(
	ctx: Pick<HostServiceContext, "db" | "runtime">,
	target: { targetConfigId?: string; targetModelId?: string | null },
): number | undefined {
	let reported: number | undefined;
	try {
		const config = target.targetConfigId
			? resolveHostAgentConfig(ctx.db, target.targetConfigId)
			: null;
		const harness = config && acpHarnessForPreset(chatLaunchPresetId(config));
		const chat = harness ? ctx.runtime.chat?.() : undefined;
		if (harness && chat)
			reported = reportedContextWindow(chat.db, harness, target.targetModelId);
	} catch (error) {
		console.warn("[session-transfer] no reported context window", error);
	}
	return reported ?? modelContextWindow(target.targetModelId);
}
