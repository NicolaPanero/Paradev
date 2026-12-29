import { gunzipSync } from "node:zlib";
import {
	type ForkProtoField,
	forkExtendProto,
	forkMapProto,
	forkProtoFalse,
	forkProtoField,
	forkReadProto,
} from "./fork-protobuf";

const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;
const OFF = "Protected bots cannot use the web or other services.";

/** The numbers of the fields in the messages between Cursor and its server. */
const APPEND = { hex: 1, binary: 4 };
const CLIENT = {
	run: 1,
	toolResult: 2,
	storage: 3,
	action: 4,
	toolControl: 5,
	answer: 6,
	heartbeat: 7,
	prewarm: 8,
};
const CLOUD_AGENTS = { run: 21, prewarm: 20 };
/** Web search, web fetch, sign-in of a server, old chats and messages to others. */
const SERVICES_OFF = Buffer.concat([17, 24, 32, 50, 51].map(forkProtoFalse));
/** Where a tool result and each kind of action say what the client can do. */
const TOOL_CONTEXTS = [[10, 1, 1]];
const ACTION_CONTEXTS = [
	[1, 2],
	[2, 2],
	[6, 2],
	[7, 1],
	[8, 4],
	[12, 3],
	[16, 2],
	[17, 9],
	[19, 3, 2],
];
const RUN_CONTEXTS = ACTION_CONTEXTS.map((path) => [2, ...path]);
const ACTION_CANCEL = 3;
const CONTROL_THROW = 2;
const SHELL_STREAM = 14;
const SHELL_ENDS = [3, 5, 6, 7, 9];
/** Results that tell the server about the client: no model waits for them. */
const NOT_FROM_A_TOOL = [1, 10, 15, 27, 36, 38, 39, 41, 42, 43, 45, 58, 59];
/** Web search, web fetch, sign-in of a server, image and Git connection. */
const ANSWERS_TO_REJECT = [2, 9, 11, 12, 14];
/** The identifier, a question, another mode and a plan. */
const ANSWERS_TO_PASS = [1, 3, 4, 7];

export interface ForkCursorMessage {
	body: Buffer;
	/** How many times the model works because of this message. */
	requests: number;
}

const without = (field: ForkProtoField, number: number) =>
	forkMapProto(field.content, (inner) =>
		inner.number === number ? null : inner.bytes,
	);

/** The server of Cursor does these things itself, so a "yes" becomes a "no". */
function answer(field: ForkProtoField): Buffer {
	const checked = forkMapProto(field.content, (inner) => {
		if (ANSWERS_TO_PASS.includes(inner.number)) return inner.bytes;
		if (!ANSWERS_TO_REJECT.includes(inner.number)) throw new Error(OFF);
		return forkProtoField(
			inner.number,
			forkProtoField(2, forkProtoField(1, OFF)),
		);
	});
	return forkProtoField(field.number, checked);
}

function endsTool({ content }: ForkProtoField): boolean {
	return forkReadProto(content).some(({ number, content: result }) =>
		number === SHELL_STREAM
			? forkReadProto(result).some((event) => SHELL_ENDS.includes(event.number))
			: !NOT_FROM_A_TOOL.includes(number),
	);
}

const holds = ({ content }: ForkProtoField, number: number) =>
	forkReadProto(content).some((field) => field.number === number);

function clientMessage(message: Buffer): ForkCursorMessage {
	let requests = 0;
	const body = forkMapProto(message, (field) => {
		const withoutServices = (content: Buffer, contexts: number[][]) =>
			forkProtoField(
				field.number,
				forkExtendProto(content, contexts, SERVICES_OFF),
			);
		switch (field.number) {
			case CLIENT.run:
				requests++;
				return withoutServices(without(field, CLOUD_AGENTS.run), RUN_CONTEXTS);
			case CLIENT.prewarm:
				return forkProtoField(
					field.number,
					without(field, CLOUD_AGENTS.prewarm),
				);
			case CLIENT.toolResult:
				if (endsTool(field)) requests++;
				return withoutServices(field.content, TOOL_CONTEXTS);
			case CLIENT.toolControl:
				if (holds(field, CONTROL_THROW)) requests++;
				return field.bytes;
			case CLIENT.action:
				if (!holds(field, ACTION_CANCEL)) requests++;
				return withoutServices(field.content, ACTION_CONTEXTS);
			case CLIENT.answer:
				return answer(field);
			case CLIENT.storage:
			case CLIENT.heartbeat:
				return field.bytes;
			default:
				throw new Error("This message of Cursor is not permitted in this bot");
		}
	});
	return { body, requests };
}

/** Checks what Cursor adds to a run, and takes out what would leave the sandbox. */
export function forkCursorAppend(
	content: Buffer,
	encoding?: string,
): ForkCursorMessage {
	const append =
		encoding === "gzip"
			? gunzipSync(content, { maxOutputLength: MAX_MESSAGE_BYTES })
			: content;
	let requests = 0;
	const body = forkMapProto(append, (field) => {
		const hex = field.number === APPEND.hex;
		if ((!hex && field.number !== APPEND.binary) || !field.content.length)
			return field.bytes;
		const checked = clientMessage(
			hex
				? Buffer.from(field.content.toString("latin1"), "hex")
				: field.content,
		);
		requests += checked.requests;
		return forkProtoField(
			field.number,
			hex ? checked.body.toString("hex") : checked.body,
		);
	});
	return { body, requests };
}
