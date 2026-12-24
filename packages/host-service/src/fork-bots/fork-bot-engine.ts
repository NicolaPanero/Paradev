import {
	type ForkBotChatEnd,
	type ForkBotChatState,
	forkChatMode,
	forkChatTail,
	forkCloseChat,
	forkOpenBotChat,
	forkReadBotChat,
	forkReadChatEnd,
	forkResumeAtReset,
} from "./fork-bot-chat";
import type { ForkBotDeps, ForkBotEngineCtx } from "./fork-bot-deps";
import {
	HANDOVER_MS,
	MAX_TRIES,
	PAUSE_AFTER_FAILURES,
	REPORT_CHARS,
	RETRY_DELAYS_MS,
	ROLLOVER_SHARE,
	ROLLOVER_TOKENS,
} from "./fork-bot-limits";
import {
	FORK_BOT_HANDOVER,
	forkBotBatch,
	forkBotNote,
	forkBotOpening,
	forkBotWake,
} from "./fork-bot-prompts";
import { forkSaysNothing } from "./fork-bot-quiet";
import {
	type ForkBotEventRow,
	type ForkBotRow,
	type ForkBotWorkRow,
	forkBotEventsIn,
	forkBotRow,
	forkBotRows,
	forkBotWakesToday,
	forkSaveBot,
	forkSaveBotEvents,
} from "./fork-bot-store";
import { type ForkBotTurnEnd, forkBotTurnEnd } from "./fork-bot-turn";
import {
	createForkBotWork,
	type ForkBotWorkRequest,
	forkRequiredBot,
} from "./fork-bot-work";

export interface ForkBots {
	/** Looks at one bot, or at all of them, and moves them on. */
	advance: (botId?: string) => void;
	/** Opens the chat of a bot, and makes it when it is not there. */
	open: (botId: string) => Promise<{ workspaceId: string; terminalId: string }>;
	delegate: (
		botId: string,
		request: ForkBotWorkRequest,
	) => Promise<ForkBotWorkRow>;
	followUp: (
		botId: string,
		workId: string,
		prompt: string,
	) => Promise<ForkBotWorkRow>;
	idle: () => Promise<void>;
	stop: () => void;
}

/** `settled`: the bot just ended a turn that events had started. */
type Step = "wait" | "again" | "settled";

/** A bot moves at most this many times before it lets go. */
const MOVES = 10;
const NEW_CHAT = {
	freshChat: false,
	handover: null,
	handoverAt: null,
	contextUsed: null,
	contextSize: null,
};

const messageOf = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

const delayAfter = (failures: number) =>
	RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length) - 1] ?? 0;

export function createForkBots(
	ctx: ForkBotEngineCtx,
	deps: ForkBotDeps,
): ForkBots {
	const work = createForkBotWork(ctx, deps);
	const tails = new Map<string, Promise<void>>();
	const driven = new Set<string>();
	const again = new Set<string>();

	/** Work with the same key runs one after the other. */
	const inTurn = <T>(key: string, run: () => Promise<T>): Promise<T> => {
		const result = (tails.get(key) ?? Promise.resolve()).then(run);
		const settled = () => {
			if (tails.get(key) === tail) tails.delete(key);
		};
		const tail: Promise<void> = result.then(settled, settled);
		tails.set(key, tail);
		return result;
	};

	const isFull = (bot: ForkBotRow, chat: ForkBotChatState) => {
		const used = chat.context?.used ?? bot.contextUsed ?? 0;
		const size = chat.context?.size ?? bot.contextSize;
		return !!size && used >= Math.min(ROLLOVER_TOKENS, size * ROLLOVER_SHARE);
	};

	const tailOf = (chat: ForkBotChatState | null) =>
		forkBotNote(chat && forkChatTail(ctx, chat.sessionId)) ??
		"The last chat has no text.";

	/** Keeps what the bot said last, also in a turn that the user started. */
	const keep = (
		bot: ForkBotRow,
		chat: ForkBotChatState,
		{ turn, reply }: Pick<ForkBotChatEnd, "turn" | "reply">,
	) => {
		forkSaveBot(ctx, bot.id, {
			sessionId: chat.sessionId,
			terminalId: chat.terminalId,
			lastActiveAt: Math.max(turn?.endedAt ?? 0, chat.turnEndedAt ?? 0),
			...(reply && !forkSaysNothing(reply)
				? { lastReply: reply.slice(0, REPORT_CHARS) }
				: {}),
			...(chat.context
				? { contextUsed: chat.context.used, contextSize: chat.context.size }
				: {}),
		});
		deps.keepMemory(bot);
	};

	/** The bot cannot work now: events wait, and after some tries the bot too. */
	const block = (bot: ForkBotRow, error: string) => {
		const failures = bot.failures + 1;
		forkSaveBot(ctx, bot.id, {
			failures,
			retryAt: deps.now() + delayAfter(failures),
			...(failures >= PAUSE_AFTER_FAILURES
				? { paused: true, pausedReason: error }
				: {}),
		});
		console.warn(`[fork-bots] ${bot.id} cannot work now: ${error}`);
	};

	const requeue = (
		events: ForkBotEventRow[],
		error: string | null,
		tries?: number,
	) =>
		forkSaveBotEvents(
			ctx,
			events,
			{
				state: "queued",
				deliveredAt: null,
				error,
				...(tries === undefined ? {} : { tries }),
			},
			deps.now(),
		);

	const settle = (
		bot: ForkBotRow,
		chat: ForkBotChatState | null,
		events: ForkBotEventRow[],
		end: ForkBotTurnEnd,
	) => {
		const now = deps.now();
		if (chat && end.turn) keep(bot, chat, end);
		if (end.kind === "done" || end.kind === "stopped") {
			forkSaveBotEvents(ctx, events, { state: "done" }, now);
			forkSaveBot(ctx, bot.id, { failures: 0, retryAt: null });
			return;
		}
		if (end.kind === "blocked") {
			requeue(events, end.error);
			block(bot, end.error ?? "The agent cannot start.");
			return;
		}
		const tries = Math.max(...events.map((event) => event.tries)) + 1;
		if (end.kind === "failed" || tries >= MAX_TRIES) {
			forkSaveBotEvents(
				ctx,
				events,
				{ state: "failed", error: end.error },
				now,
			);
			return;
		}
		requeue(events, end.error, tries);
		if (end.cause === "context_too_long")
			forkSaveBot(ctx, bot.id, {
				freshChat: true,
				handover: tailOf(chat),
				handoverAt: now,
			});
		else if (end.kind === "passing")
			forkSaveBot(ctx, bot.id, { retryAt: now + delayAfter(tries) });
	};

	const due = (bot: ForkBotRow): ForkBotEventRow[] => {
		const now = deps.now();
		if (bot.retryAt !== null && bot.retryAt > now) return [];
		const automatic =
			!bot.paused && forkBotWakesToday(ctx, bot.id, now) < bot.maxWakes;
		return forkBotBatch(
			forkBotEventsIn(ctx, bot.id, "queued").filter(
				(event) => event.manual || automatic,
			),
		);
	};

	/** The events as they go out: what does not fit waits for the next message. */
	const complete = async (events: ForkBotEventRow[]) =>
		forkBotBatch(
			await Promise.all(
				events.map(async (event) => {
					const details = await deps
						.details(event)
						.catch(
							(error) => `Paradev could not read more: ${messageOf(error)}`,
						);
					return details
						? { ...event, text: `${event.text}\n\n${details}` }
						: event;
				}),
			),
		);

	/** Asks for a note about this chat, before a new chat takes its place. */
	const askNote = async (
		bot: ForkBotRow,
		chat: ForkBotChatState,
	): Promise<Step> => {
		const open =
			chat.status === "limited"
				? null
				: await forkOpenBotChat(ctx, chat).catch(() => null);
		forkSaveBot(ctx, bot.id, {
			freshChat: true,
			handover: open ? null : tailOf(chat),
			handoverAt: deps.now(),
		});
		open?.send(FORK_BOT_HANDOVER);
		return open ? "wait" : "again";
	};

	/** Sends events to a bot: in its chat, or in a new one that takes its place. */
	const deliver = async (
		bot: ForkBotRow,
		waiting: ForkBotEventRow[],
		chat: ForkBotChatState | null,
		replace: boolean,
	) => {
		const events = await complete(waiting);
		const text = forkBotWake(events);
		const mark = () => {
			const now = deps.now();
			forkSaveBotEvents(
				ctx,
				events,
				{ state: "delivered", deliveredAt: now, error: null },
				now,
			);
		};
		try {
			const { workspaceId } = await deps.home(bot);
			const open = chat && !replace ? await forkOpenBotChat(ctx, chat) : null;
			if (open) {
				mark();
				open.send(text);
				forkSaveBot(ctx, bot.id, {
					sessionId: open.sessionId,
					terminalId: open.terminalId,
					retryAt: null,
				});
				return;
			}
			const handover =
				bot.handover ??
				(chat && forkBotNote(forkChatTail(ctx, chat.sessionId)));
			mark();
			const started = await deps.launch({
				workspaceId,
				agent: bot.agent,
				mode: chat && forkChatMode(ctx, chat.sessionId),
				prompt: `${forkBotOpening({ ...bot, handover })}\n\n${text}`,
			});
			forkSaveBot(ctx, bot.id, { ...started, ...NEW_CHAT, retryAt: null });
			if (chat)
				await forkCloseChat(ctx, chat.sessionId).catch((error) =>
					console.warn("[fork-bots] could not close the old chat", error),
				);
		} catch (error) {
			requeue(events, messageOf(error));
			block(bot, messageOf(error));
		}
	};

	const step = async (bot: ForkBotRow, settled: boolean): Promise<Step> => {
		const chat = forkReadBotChat(ctx, bot);
		if (chat?.status === "limited") forkResumeAtReset(ctx, chat.sessionId);

		const delivered = forkBotEventsIn(ctx, bot.id, "delivered");
		if (delivered.length > 0) {
			// The user gave the bot another agent while its account waits.
			if (chat?.status === "limited" && bot.freshChat) {
				requeue(delivered, null, 1);
				return "again";
			}
			const since = Math.max(
				...delivered.map((event) => event.deliveredAt ?? 0),
			);
			const end = forkBotTurnEnd(ctx, deps, chat, since);
			if (!end) return "wait";
			settle(bot, chat, delivered, end);
			return "settled";
		}

		if (bot.handoverAt !== null && bot.handover === null) {
			const end = forkBotTurnEnd(ctx, deps, chat, bot.handoverAt);
			if (!end && deps.now() - bot.handoverAt < HANDOVER_MS) return "wait";
			const endedAt = end?.turn?.endedAt ?? deps.now();
			forkSaveBot(ctx, bot.id, {
				handover:
					(end?.kind === "done" ? forkBotNote(end.reply) : null) ??
					tailOf(chat),
				handoverAt: endedAt,
				lastActiveAt: endedAt,
			});
			deps.keepMemory(bot);
			return "again";
		}

		if (
			chat?.status === "idle" &&
			chat.turnEndedAt !== null &&
			chat.turnEndedAt > (bot.lastActiveAt ?? 0)
		) {
			keep(bot, chat, forkReadChatEnd(ctx, chat.sessionId));
			return "again";
		}

		const events = due(bot);
		const replace = !!chat && (bot.freshChat || isFull(bot, chat));
		if (events.length === 0 && !(settled && replace)) return "wait";
		if (chat && ["starting", "working", "needs_input"].includes(chat.status))
			return "wait";
		if (chat?.status === "limited" && !bot.freshChat) return "wait";
		if (chat && replace) {
			const { turn } = forkReadChatEnd(ctx, chat.sessionId);
			const isNoted =
				bot.handover !== null &&
				(turn?.startedAt ?? 0) <= (bot.handoverAt ?? 0);
			if (turn && !isNoted) return askNote(bot, chat);
		}
		if (events.length > 0) await deliver(bot, events, chat, replace);
		return "wait";
	};

	const run = async (botId: string) => {
		let settled = false;
		for (let move = 0; move < MOVES && !deps.stopped(); move++) {
			const bot = forkBotRow(ctx, botId);
			if (!bot) return;
			work.follow(bot);
			const next = await step(bot, settled);
			if (next === "wait") return;
			settled ||= next === "settled";
		}
	};

	const drive = (botId: string) => {
		if (deps.stopped()) return;
		if (driven.has(botId)) {
			again.add(botId);
			return;
		}
		driven.add(botId);
		void inTurn(botId, () =>
			run(botId)
				.catch((error) =>
					console.warn("[fork-bots] a bot could not go on", error),
				)
				.finally(() => {
					driven.delete(botId);
					if (again.delete(botId)) drive(botId);
				}),
		);
	};

	const thenDrive = async <T>(botId: string, result: Promise<T>) => {
		const value = await result;
		drive(botId);
		return value;
	};

	return {
		advance: (botId) => {
			if (botId) return drive(botId);
			for (const bot of forkBotRows(ctx)) drive(bot.id);
		},
		open: (botId) =>
			inTurn(botId, async () => {
				const bot = forkRequiredBot(ctx, botId);
				const { workspaceId } = await deps.home(bot);
				const chat = forkReadBotChat(ctx, { ...bot, workspaceId });
				const open = chat && (await forkOpenBotChat(ctx, chat));
				const { sessionId, terminalId } =
					open ??
					(await deps.launch({ workspaceId, agent: bot.agent, prompt: "" }));
				forkSaveBot(ctx, botId, {
					sessionId,
					terminalId,
					...(open ? {} : NEW_CHAT),
				});
				return { workspaceId, terminalId };
			}),
		delegate: (botId, request) =>
			thenDrive(
				botId,
				inTurn(`work:${botId}`, () => work.delegate(botId, request)),
			),
		followUp: (botId, workId, prompt) =>
			thenDrive(
				botId,
				inTurn(`work:${botId}`, () => work.followUp(botId, workId, prompt)),
			),
		idle: async () => {
			while (tails.size > 0) await Promise.all(tails.values());
		},
		stop: () => again.clear(),
	};
}
