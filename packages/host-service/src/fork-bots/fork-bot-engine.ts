import { randomUUID } from "node:crypto";
import {
	type ForkBotChatEnd,
	type ForkBotChatState,
	forkAwaitsOwnWork,
	forkChatMode,
	forkChatTail,
	forkCloseChat,
	forkOpenBotChat,
	forkReadBotChat,
	forkReadChatEnd,
	forkReadFirstAnswer,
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
	forkPropose,
	forkReplyForUser,
	forkRequireCurrent,
	forkStopBot,
	forkWorkProposal,
} from "./fork-bot-policy";
import {
	FORK_BOT_GREETING,
	FORK_BOT_HANDOVER,
	forkBotBatch,
	forkBotIdentityKey,
	forkBotNote,
	forkBotOpening,
	forkBotWake,
} from "./fork-bot-prompts";
import { forkReplyToShow } from "./fork-bot-quiet";
import {
	type ForkBotEventRow,
	type ForkBotRow,
	type ForkBotWorkRow,
	forkBotCanWake,
	forkBotEventsIn,
	forkBotIsAsked,
	forkBotRow,
	forkBotRows,
	forkCountBotWake,
	forkSaveBot,
	forkSaveBotEvents,
	forkStoppedRules,
	forkWritesNote,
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

const isBusy = ({ status }: ForkBotChatState) =>
	status === "starting" || status === "working" || status === "needs_input";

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

	/** Whether the note tells all that happened in the chat. */
	const isNoted = (bot: ForkBotRow, turn: ForkBotChatEnd["turn"]) =>
		bot.handover !== null && (turn?.endedAt ?? 0) <= (bot.handoverAt ?? 0);

	const tailOf = (chat: ForkBotChatState | null) =>
		forkBotNote(chat && forkChatTail(ctx, chat.sessionId)) ??
		"The last chat has no text.";

	/** The chat the bot works in. The size of another chat does not count for it. */
	const placeOf = (
		bot: ForkBotRow,
		chat: Pick<ForkBotChatState, "sessionId" | "terminalId"> &
			Partial<Pick<ForkBotChatState, "context">>,
	) => ({
		sessionId: chat.sessionId,
		terminalId: chat.terminalId,
		...(chat.context || chat.sessionId !== bot.sessionId
			? {
					contextUsed: chat.context?.used ?? null,
					contextSize: chat.context?.size ?? null,
				}
			: {}),
	});

	const isFull = (bot: ForkBotRow, chat: ForkBotChatState) => {
		const { contextUsed, contextSize } = { ...bot, ...placeOf(bot, chat) };
		return (
			!!contextUsed &&
			!!contextSize &&
			contextUsed >= Math.min(ROLLOVER_TOKENS, contextSize * ROLLOVER_SHARE)
		);
	};

	/** Keeps what the bot said last, also in a turn that the user started. */
	const keep = (
		bot: ForkBotRow,
		chat: ForkBotChatState,
		{ turn, reply }: Pick<ForkBotChatEnd, "turn" | "reply">,
		events: ForkBotEventRow[] = [],
	) => {
		const shown = forkReplyToShow(reply, events);
		forkSaveBot(ctx, bot.id, {
			...placeOf(bot, chat),
			lastActiveAt: Math.max(turn?.endedAt ?? 0, chat.turnEndedAt ?? 0),
			...(shown
				? { lastReply: forkReplyForUser(shown).slice(0, REPORT_CHARS) }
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
		if (chat && end.turn) keep(bot, chat, end, events);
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
		const isLast = (event: ForkBotEventRow) =>
			end.kind === "failed" || event.tries + 1 >= MAX_TRIES;
		forkSaveBotEvents(
			ctx,
			events.filter(isLast),
			{ state: "failed", error: end.error },
			now,
		);
		const left = events.filter((event) => !isLast(event));
		for (const event of left) requeue([event], end.error, event.tries + 1);
		if (end.cause === "context_too_long")
			forkSaveBot(ctx, bot.id, {
				freshChat: true,
				handover: tailOf(chat),
				handoverAt: now,
			});
		else if (end.kind === "passing" && left.length > 0)
			forkSaveBot(ctx, bot.id, {
				retryAt:
					now + delayAfter(Math.max(...left.map((event) => event.tries)) + 1),
			});
	};

	const due = (bot: ForkBotRow): ForkBotEventRow[] => {
		const now = deps.now();
		if (bot.retryAt !== null && bot.retryAt > now) return [];
		const canWake = forkBotCanWake(bot, now);
		const stopped = forkStoppedRules(ctx);
		return forkBotBatch(
			forkBotEventsIn(ctx, bot.id, "queued").filter(
				({ manual, ruleId }) =>
					manual || (canWake && !(ruleId && stopped.has(ruleId))),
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
					const data = [event.data, details].filter(Boolean).join("\n\n");
					return data ? { ...event, data } : event;
				}),
			),
		);

	/** Marks the events that still wait as sent. */
	const take = (
		botId: string,
		events: ForkBotEventRow[],
	): ForkBotEventRow[] => {
		const waiting = new Set(
			forkBotEventsIn(ctx, botId, "queued").map((event) => event.id),
		);
		const taken = events.filter((event) => waiting.has(event.id));
		const now = deps.now();
		forkSaveBotEvents(
			ctx,
			taken,
			{ state: "delivered", deliveredAt: now, error: null },
			now,
		);
		return taken;
	};

	/** Starts a chat that takes the place of `old`. */
	const start = async (
		bot: ForkBotRow,
		workspaceId: string,
		old: ForkBotChatState | null,
		prompt: string,
		manual = false,
	) => {
		const started = await deps.launch({
			bot,
			manual,
			workspaceId,
			agent: bot.agent,
			mode: old && forkChatMode(ctx, old.sessionId),
			prompt,
		});
		if (!forkBotRow(ctx, bot.id)) await deps.leave(workspaceId);
		let now: ForkBotRow;
		try {
			now = forkRequireCurrent(ctx, bot);
		} catch (error) {
			await forkCloseChat(ctx, started.sessionId);
			throw error;
		}
		forkSaveBot(ctx, bot.id, {
			...started,
			...NEW_CHAT,
			freshChat: forkBotIdentityKey(now) !== forkBotIdentityKey(bot),
			retryAt: null,
		});
		if (old)
			await forkCloseChat(ctx, old.sessionId).catch((error) =>
				console.warn("[fork-bots] could not close the old chat", error),
			);
		return started;
	};

	/** Asks for a note about this chat, before a new chat takes its place. */
	const askNote = async (
		bot: ForkBotRow,
		chat: ForkBotChatState,
	): Promise<Step> => {
		const open =
			chat.status === "limited"
				? null
				: await forkOpenBotChat(ctx, chat).catch(() => null);
		const current = forkRequireCurrent(ctx, bot);
		if (current.paused) return "wait";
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
		original: ForkBotRow,
		waiting: ForkBotEventRow[],
		chat: ForkBotChatState | null,
		replace: boolean,
	) => {
		const botId = original.id;
		const events = await complete(waiting);
		// The user can change or delete the bot at each `await`.
		const bot = forkBotRow(ctx, botId);
		if (
			!bot ||
			bot.stopped ||
			bot.generation !== original.generation ||
			(bot.paused && !events.some((e) => e.manual))
		)
			return;
		try {
			const { workspaceId } = await deps.home(bot);
			const open =
				chat && !replace && workspaceId === bot.workspaceId
					? await forkOpenBotChat(ctx, chat)
					: null;
			const current = forkRequireCurrent(ctx, bot);
			const eligible = new Set(due(current).map((e) => e.id));
			const taken = take(
				botId,
				events.filter((e) => eligible.has(e.id)),
			);
			if (taken.length === 0) {
				if (!forkBotRow(ctx, botId)) await deps.leave(workspaceId);
				return;
			}
			const text = forkBotWake(taken, randomUUID().replaceAll("-", ""));
			if (open) {
				open.send(text);
				forkSaveBot(ctx, botId, { ...placeOf(bot, open), retryAt: null });
			} else {
				const handover =
					bot.handover ??
					(chat && forkBotNote(forkChatTail(ctx, chat.sessionId)));
				const opening = forkBotOpening({ ...bot, handover });
				await start(
					bot,
					workspaceId,
					chat,
					`${opening}\n\n${text}`,
					taken.every((e) => e.manual),
				);
			}
			if (taken.some((event) => !event.manual))
				forkCountBotWake(ctx, botId, deps.now());
		} catch (error) {
			const latest = forkBotRow(ctx, botId);
			if (!latest || latest.stopped || latest.generation !== bot.generation)
				return;
			requeue(events, messageOf(error));
			if (latest.paused) return;
			block(bot, messageOf(error));
		}
	};

	const step = async (bot: ForkBotRow, settled: boolean): Promise<Step> => {
		const chat = forkReadBotChat(ctx, bot, forkBotIsAsked(ctx, bot));
		if (!bot.paused && chat?.status === "limited")
			forkResumeAtReset(ctx, chat.sessionId);

		const delivered = forkBotEventsIn(ctx, bot.id, "delivered");
		if (delivered.length > 0) {
			// The user gave the bot another agent while its account waits.
			if (chat?.status === "limited" && bot.freshChat) {
				for (const event of delivered) requeue([event], null, event.tries + 1);
				return "again";
			}
			const since = Math.max(
				...delivered.map((event) => event.deliveredAt ?? 0),
			);
			// What the user writes after the answer is no longer about the events.
			const answer = chat && forkReadFirstAnswer(ctx, chat.sessionId, since);
			const end: ForkBotTurnEnd | null = answer
				? { ...answer, kind: "done", cause: null, error: null }
				: forkBotTurnEnd(ctx, deps, chat, since);
			if (!end) return "wait";
			settle(bot, chat, delivered, end);
			const proposal =
				end.kind === "done" && end.reply && bot.profile !== "full"
					? forkWorkProposal(end.reply)
					: undefined;
			if (proposal)
				try {
					if (bot.profile === "autonomous")
						await inTurn(`work:${bot.id}`, () =>
							work.delegate(bot.id, {
								...proposal,
								approvedGeneration: bot.generation,
							}),
						);
					else forkPropose(ctx, bot, proposal, deps.now());
				} catch (error) {
					if (forkBotRow(ctx, bot.id)?.generation === bot.generation)
						forkSaveBotEvents(
							ctx,
							delivered,
							{ state: "failed", error: messageOf(error) },
							deps.now(),
						);
				}
			return "settled";
		}

		if (forkWritesNote(bot)) {
			const askedAt = bot.handoverAt ?? 0;
			const answer = chat && forkReadFirstAnswer(ctx, chat.sessionId, askedAt);
			const end = answer ?? forkBotTurnEnd(ctx, deps, chat, askedAt);
			if (!end && deps.now() - askedAt < HANDOVER_MS) return "wait";
			const endedAt = end?.turn?.endedAt ?? deps.now();
			forkSaveBot(ctx, bot.id, {
				handover: forkBotNote(answer?.reply) ?? tailOf(chat),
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
		const replace =
			!!chat &&
			(bot.freshChat || isFull(bot, chat)) &&
			!forkAwaitsOwnWork(chat, deps.now());
		if (events.length === 0 && !(settled && replace)) return "wait";
		if (chat && isBusy(chat)) return "wait";
		if (chat?.status === "limited" && !bot.freshChat) return "wait";
		if (chat && replace) {
			const { turn } = forkReadChatEnd(ctx, chat.sessionId);
			if (turn && !isNoted(bot, turn)) return askNote(bot, chat);
		}
		if (events.length > 0) await deliver(bot, events, chat, replace);
		return "wait";
	};

	const run = async (botId: string) => {
		let settled = false;
		for (let move = 0; move < MOVES && !deps.stopped(); move++) {
			const bot = forkBotRow(ctx, botId);
			if (!bot || bot.stopped) return;
			if (bot.projectIds.some((id) => !deps.project(id))) {
				await forkStopBot(ctx, bot);
				return;
			}
			if (
				forkBotEventsIn(ctx, bot.id, "delivered").some(
					(e) =>
						e.deliveredAt !== null &&
						deps.now() - e.deliveredAt >= bot.maxMinutes * 60000,
				)
			) {
				await forkStopBot(ctx, bot);
				return;
			}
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
				forkRequireCurrent(ctx, bot);
				const { workspaceId } = await deps.home(bot);
				forkRequireCurrent(ctx, bot);
				const isAsked = forkBotIsAsked(ctx, bot);
				const chat = forkReadBotChat(ctx, bot, isAsked);
				const replace =
					workspaceId !== bot.workspaceId ||
					(bot.freshChat &&
						!isAsked &&
						!!chat &&
						!isBusy(chat) &&
						!forkAwaitsOwnWork(chat, deps.now()));
				const open = chat && !replace && (await forkOpenBotChat(ctx, chat));
				if (open) {
					forkRequireCurrent(ctx, bot);
					forkSaveBot(ctx, botId, placeOf(bot, open));
					return { workspaceId, terminalId: open.terminalId };
				}
				const turn = chat && forkReadChatEnd(ctx, chat.sessionId).turn;
				const handover = isNoted(bot, turn) ? bot.handover : tailOf(chat);
				const { terminalId } = await start(
					bot,
					workspaceId,
					chat,
					turn || bot.handover
						? `${forkBotOpening({ ...bot, handover })}\n\n${FORK_BOT_GREETING}`
						: "",
					true,
				);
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
