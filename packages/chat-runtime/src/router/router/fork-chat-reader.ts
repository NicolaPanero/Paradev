import {
	emptySnapshot,
	outlineSnapshot,
	reduceMany,
	type SessionSnapshot,
	type StoredItem,
} from "@superset/chat/core";
import type {
	DurableEnvelope,
	GetItemBodiesInput,
	GetOutlineInput,
	SessionState,
} from "@superset/chat/protocol";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import type {
	ItemBodiesResult,
	OutlineResult,
} from "../../commands/commands/commands";
import { type ChatDb, chatJournal } from "../../db";
import { readSessionRow } from "../../projection";
import { type ChatResetReason, latestSeq, parseJournalRow } from "../../replay";
import { SubagentItems } from "../../stream";

const PAGE_ROWS = 200;
const MAX_ITEMS = 30_000;

type Chat = {
	epoch: string;
	seq: number;
	/** Tool calls are kept without their bodies. */
	snapshot: SessionSnapshot;
	/** The journal row that holds the newest state of each tool call. */
	callRows: Map<string, number>;
};

type Unreadable = { ok: false; reset: ChatResetReason };

export type ForkChatReaderOptions = {
	pageRows?: number;
	maxItems?: number;
	pause?: () => Promise<void>;
};

/**
 * Answers the outline and the tool call bodies of a chat. It reads a long chat
 * in small pages and lets the service work between them, then keeps the chat
 * without its bodies and reads only what is new.
 */
export class ForkChatReader {
	private readonly chats = new Map<string, Chat>();
	private readonly subagents: SubagentItems;
	private readonly pageRows: number;
	private readonly maxItems: number;
	private readonly pause: () => Promise<void>;

	constructor(
		private readonly db: ChatDb,
		options: ForkChatReaderOptions = {},
	) {
		this.subagents = new SubagentItems(db);
		this.pageRows = options.pageRows ?? PAGE_ROWS;
		this.maxItems = options.maxItems ?? MAX_ITEMS;
		this.pause =
			options.pause ?? (() => new Promise((resolve) => setImmediate(resolve)));
	}

	outline(input: GetOutlineInput): Promise<OutlineResult> {
		return this.withNewest(input.sessionId, ({ snapshot }) => ({
			ok: true,
			outline: {
				session: snapshot.session,
				turns: [...snapshot.turns.values()],
				items: [...snapshot.items.values()].filter((stored) =>
					this.shows(input, stored),
				),
				cursor: snapshot.cursor,
			},
		}));
	}

	bodies(input: GetItemBodiesInput): Promise<ItemBodiesResult> {
		return this.withNewest(
			input.sessionId,
			(chat, harness): ItemBodiesResult => {
				const shown = input.itemIds.flatMap((id) => {
					const stored = chat.snapshot.items.get(id);
					return stored && this.shows(input, stored) ? [stored] : [];
				});
				const calls = this.wholeCalls(input.sessionId, chat, shown, harness);
				if (!calls) return { ok: false, reset: "journal_missing" };
				return {
					ok: true,
					items: shown.map((stored) => calls.get(stored.item.id) ?? stored),
				};
			},
		);
	}

	private shows(
		input: { sessionId: string; nestedSubagents?: boolean },
		stored: StoredItem,
	): boolean {
		return (
			input.nestedSubagents === true ||
			!this.subagents.hides(input.sessionId, stored.item)
		);
	}

	/** `use` runs in the same tick as the last read, so no newer row is missed. */
	private async withNewest<T>(
		sessionId: string,
		use: (chat: Chat, harness: string) => T,
	): Promise<T | Unreadable> {
		let chat = this.chats.get(sessionId);
		for (;;) {
			const session = readSessionRow(this.db, sessionId);
			if (!session) return { ok: false, reset: "session_not_found" };
			const { epoch, harness } = session;
			if (
				chat?.epoch !== epoch ||
				chat.seq > latestSeq(this.db, sessionId, epoch)
			) {
				chat = {
					epoch,
					seq: 0,
					snapshot: emptySnapshot(),
					callRows: new Map(),
				};
				this.chats.set(sessionId, chat);
			}
			const envelopes = this.nextPage(sessionId, chat);
			if (!envelopes) return { ok: false, reset: "journal_missing" };
			this.add(chat, envelopes, harness);
			if (envelopes.length < this.pageRows) {
				this.keep(sessionId, chat);
				return use(chat, harness);
			}
			await this.pause();
		}
	}

	private nextPage(sessionId: string, chat: Chat): DurableEnvelope[] | null {
		return this.parsed(
			this.db
				.select()
				.from(chatJournal)
				.where(
					and(
						eq(chatJournal.sessionId, sessionId),
						eq(chatJournal.epoch, chat.epoch),
						gt(chatJournal.seq, chat.seq),
					),
				)
				.orderBy(asc(chatJournal.seq))
				.limit(this.pageRows)
				.all(),
		);
	}

	private parsed(
		rows: (typeof chatJournal.$inferSelect)[],
	): DurableEnvelope[] | null {
		try {
			return rows.map(parseJournalRow);
		} catch {
			return null;
		}
	}

	private add(chat: Chat, envelopes: DurableEnvelope[], harness: string): void {
		const last = envelopes.at(-1);
		if (!last) return;
		const next = reduceMany(withHarness(chat.snapshot, harness), envelopes);
		const calls = new Map<string, StoredItem>();
		for (const envelope of envelopes) {
			this.subagents.observe(envelope);
			const { event, cursor } = envelope;
			if (event.type !== "item" || event.item.kind !== "tool_call") continue;
			const stored = next.items.get(event.item.id);
			if (stored) calls.set(event.item.id, stored);
			chat.callRows.set(event.item.id, cursor.seq);
		}
		const items = new Map(next.items);
		for (const stored of outlineSnapshot({ ...next, items: calls }).items)
			items.set(stored.item.id, stored);
		const session =
			chat.snapshot.session ||
			envelopes.some(({ event }) => event.type === "session")
				? next.session
				: null;
		chat.snapshot = { ...next, session, items };
		chat.seq = last.cursor.seq;
	}

	private wholeCalls(
		sessionId: string,
		chat: Chat,
		shown: readonly StoredItem[],
		harness: string,
	): ReadonlyMap<string, StoredItem> | null {
		const seqs = shown.flatMap(
			(stored) => chat.callRows.get(stored.item.id) ?? [],
		);
		if (seqs.length === 0) return new Map();
		const envelopes = this.parsed(
			this.db
				.select()
				.from(chatJournal)
				.where(
					and(
						eq(chatJournal.sessionId, sessionId),
						eq(chatJournal.epoch, chat.epoch),
						inArray(chatJournal.seq, seqs),
					),
				)
				.all(),
		);
		return (
			envelopes &&
			reduceMany(
				withHarness(
					{ ...emptySnapshot(), session: chat.snapshot.session },
					harness,
				),
				envelopes,
			).items
		);
	}

	private keep(sessionId: string, chat: Chat): void {
		this.chats.delete(sessionId);
		this.chats.set(sessionId, chat);
		let items = 0;
		for (const { snapshot } of this.chats.values())
			items += snapshot.items.size;
		for (const [id, { snapshot }] of this.chats) {
			if (items <= this.maxItems || id === sessionId) break;
			items -= snapshot.items.size;
			this.chats.delete(id);
			this.subagents.forget(id);
		}
	}
}

/** Tool calls are normalized by harness, which a page can hold before the session event that names it. */
function withHarness(
	snapshot: SessionSnapshot,
	harness: string,
): SessionSnapshot {
	const session: SessionState = snapshot.session ?? { status: "idle", harness };
	return { ...snapshot, session };
}
