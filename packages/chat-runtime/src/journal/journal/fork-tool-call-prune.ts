import type { DurableEvent } from "@superset/chat/protocol";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { ChatDb } from "../../db";
import { chatJournal } from "../../db";

const BATCH_ROWS = 100;
const MAX_TRACKED = 4096;

const itemId = sql<
	string | null
>`json_extract(${chatJournal.eventJson}, '$.item.id')`;
const itemKind = sql<
	string | null
>`json_extract(${chatJournal.eventJson}, '$.item.kind')`;
const itemStatus = sql<
	string | null
>`json_extract(${chatJournal.eventJson}, '$.item.status')`;

type Snapshots = { last: number; superseded: number[] };
const tracked = new WeakMap<ChatDb, Map<string, Snapshots>>();

function removeSnapshots(
	db: ChatDb,
	scope: { sessionId: string; epoch: string; itemId: string },
	seqs: number[],
): number {
	let removed = 0;
	for (let at = 0; at < seqs.length; at += BATCH_ROWS)
		removed += db
			.delete(chatJournal)
			.where(
				and(
					eq(chatJournal.sessionId, scope.sessionId),
					eq(chatJournal.epoch, scope.epoch),
					inArray(chatJournal.seq, seqs.slice(at, at + BATCH_ROWS)),
					eq(itemId, scope.itemId),
				),
			)
			.run().changes;
	return removed;
}

/**
 * Every tool call update stores the whole call again. Once the call settles,
 * only the first snapshot, which holds its place in the chat, and the newest
 * one, which holds its content, are kept.
 */
export function keepSettledToolCall(
	db: ChatDb,
	sessionId: string,
	epoch: string,
	seq: number,
	event: DurableEvent,
): void {
	if (event.type !== "item" || event.item.kind !== "tool_call") return;
	let calls = tracked.get(db);
	if (!calls) {
		calls = new Map();
		tracked.set(db, calls);
	}
	const key = `${sessionId}\u0000${epoch}\u0000${event.item.id}`;
	const known = calls.get(key);
	const superseded = known?.superseded ?? [];
	if (known && known.last >= 0) superseded.push(known.last);
	if (event.item.status !== "running" && superseded.length > 0)
		removeSnapshots(
			db,
			{ sessionId, epoch, itemId: event.item.id },
			superseded.splice(0),
		);
	calls.delete(key);
	// -1 marks the first snapshot as one to keep.
	calls.set(key, { last: known ? seq : -1, superseded });
	if (calls.size > MAX_TRACKED) {
		const oldest = calls.keys().next().value;
		if (oldest !== undefined) calls.delete(oldest);
	}
}

/** Applies the same rule to stored chats, in small batches. */
export async function pruneStoredToolCalls(
	db: ChatDb,
	pause: () => Promise<void> = () =>
		new Promise((resolve) => setTimeout(resolve, 5)),
): Promise<number> {
	const sessions = db
		.selectDistinct({
			sessionId: chatJournal.sessionId,
			epoch: chatJournal.epoch,
		})
		.from(chatJournal)
		.all();
	let removed = 0;
	for (const { sessionId, epoch } of sessions) {
		const calls = new Map<string, Snapshots & { settled: boolean }>();
		let after = -1;
		for (;;) {
			const rows = db
				.select({
					seq: chatJournal.seq,
					id: itemId,
					kind: itemKind,
					status: itemStatus,
				})
				.from(chatJournal)
				.where(
					and(
						eq(chatJournal.sessionId, sessionId),
						eq(chatJournal.epoch, epoch),
						gt(chatJournal.seq, after),
						sql`json_valid(${chatJournal.eventJson})`,
					),
				)
				.orderBy(asc(chatJournal.seq))
				.limit(BATCH_ROWS)
				.all();
			for (const row of rows) {
				after = row.seq;
				if (row.kind !== "tool_call" || !row.id) continue;
				const settled = row.status !== "running";
				const call = calls.get(row.id);
				if (!call) {
					calls.set(row.id, { last: -1, superseded: [], settled });
					continue;
				}
				if (call.last >= 0) call.superseded.push(call.last);
				call.last = row.seq;
				call.settled = settled;
			}
			await pause();
			if (rows.length < BATCH_ROWS) break;
		}
		for (const [id, call] of calls) {
			if (!call.settled || call.superseded.length === 0) continue;
			removed += removeSnapshots(
				db,
				{ sessionId, epoch, itemId: id },
				call.superseded,
			);
			await pause();
		}
	}
	return removed;
}
