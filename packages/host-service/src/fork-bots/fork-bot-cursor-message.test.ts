import { expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { forkCursorAppend } from "./fork-bot-cursor-message";
import { forkProtoField as field, forkReadProto } from "./fork-protobuf";

const asText = (message: Buffer) => field(1, message.toString("hex"));
const asBytes = (message: Buffer) => field(4, message);
/** The fields 20 and 21, with the value `true`. */
const CLOUD = {
	prewarm: Buffer.from([160, 1, 1]),
	run: Buffer.from([168, 1, 1]),
};

test("a yes to something that the server of Cursor does becomes a no", () => {
	const id = Buffer.from([8, 1]);
	const answer = (kind: number, content: Buffer) =>
		asText(field(6, Buffer.concat([id, field(kind, content)])));
	const yes = field(1, "");
	const no = field(
		2,
		field(1, "Protected bots cannot use the web or other services."),
	);
	for (const service of [2, 9, 11, 12, 14])
		expect(forkCursorAppend(answer(service, yes)).body).toEqual(
			answer(service, no),
		);
	const plan = answer(7, yes);
	expect(forkCursorAppend(plan).body).toEqual(plan);
	expect(() => forkCursorAppend(answer(13, yes))).toThrow("cannot use the web");
});

test("the server of Cursor hears that the web and its other services are off", () => {
	const webOn = Buffer.from([136, 1, 1]);
	/** The fields 17, 24, 32, 50 and 51, with the value `false`. */
	const allOff = Buffer.from(
		[
			[136, 1, 0],
			[192, 1, 0],
			[128, 2, 0],
			[144, 3, 0],
			[152, 3, 0],
		].flat(),
	);
	const at = (path: number[], content: Buffer): Buffer =>
		path.reduceRight((inner, number) => field(number, inner), content);
	const action = [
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
	for (const path of [
		[2, 10, 1, 1],
		...action.map((rest) => [1, 2, ...rest]),
		...action.map((rest) => [4, ...rest]),
	])
		expect(forkCursorAppend(asText(at(path, webOn))).body).toEqual(
			asText(at(path, Buffer.concat([webOn, allOff]))),
		);
	const message = asText(at([1, 2, 1, 1], webOn));
	expect(forkCursorAppend(message).body).toEqual(message);
});

test("a run cannot start agents in the cloud, in each form of its message", () => {
	const rest = Buffer.concat([field(4, "hello"), field(9, "model")]);
	const run = field(1, Buffer.concat([rest, CLOUD.run]));
	const prewarm = field(8, Buffer.concat([rest, CLOUD.prewarm]));
	expect(forkCursorAppend(asText(run)).body).toEqual(asText(field(1, rest)));
	expect(forkCursorAppend(gzipSync(asBytes(run)), "gzip").body).toEqual(
		asBytes(field(1, rest)),
	);
	expect(forkCursorAppend(asBytes(prewarm)).body).toEqual(
		asBytes(field(8, rest)),
	);
});

test("each time that the model works counts once", () => {
	const commandEvent = (event: number) => field(2, field(14, field(event, "")));
	const counted = {
		run: field(1, ""),
		toolResult: field(2, field(7, "")),
		toolFailure: field(5, field(2, "")),
		commandEnd: commandEvent(3),
		action: field(4, field(1, "")),
		folderOfTheClient: field(2, field(10, "")),
		commandOutput: commandEvent(1),
		stop: field(4, field(3, "")),
		heartbeat: field(7, ""),
	};
	expect(
		Object.entries(counted).flatMap(([name, message]) =>
			forkCursorAppend(asText(message)).requests ? [name] : [],
		),
	).toEqual(["run", "toolResult", "toolFailure", "commandEnd", "action"]);
});

test("a message that is not known or not complete does not pass", () => {
	expect(() => forkCursorAppend(asText(field(9, "")))).toThrow("not permitted");
	const cut = asText(field(1, "hello")).subarray(0, -1);
	expect(() => forkReadProto(cut)).toThrow("not complete");
});
