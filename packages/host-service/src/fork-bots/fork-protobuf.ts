/** A field of a protobuf message whose schema is not at hand. */
export interface ForkProtoField {
	number: number;
	/** The whole field, as it came. */
	bytes: Buffer;
	/** Empty for a field that is a number. */
	content: Buffer;
}

const VARINT = 0;
const FIXED_64 = 1;
const SIZED = 2;
const FIXED_32 = 5;

export function forkReadProto(message: Buffer): ForkProtoField[] {
	let at = 0;
	const varint = () => {
		let value = 0;
		for (let scale = 1; ; scale *= 128) {
			const byte = message[at++];
			if (byte === undefined) throw new Error("The message is not complete");
			value += (byte & 127) * scale;
			if (byte < 128) return value;
		}
	};
	const fields: ForkProtoField[] = [];
	while (at < message.length) {
		const start = at;
		const key = varint();
		const wire = key % 8;
		let content = message.subarray(0, 0);
		if (wire === VARINT) varint();
		else if (wire === FIXED_64) at += 8;
		else if (wire === FIXED_32) at += 4;
		else if (wire === SIZED) {
			const size = varint();
			content = message.subarray(at, at + size);
			at += size;
		} else throw new Error("The message is not valid");
		if (at > message.length) throw new Error("The message is not complete");
		fields.push({
			number: Math.floor(key / 8),
			bytes: message.subarray(start, at),
			content,
		});
	}
	return fields;
}

function varintBytes(value: number): Buffer {
	const bytes: number[] = [];
	let rest = value;
	while (rest > 127) {
		bytes.push((rest % 128) + 128);
		rest = Math.floor(rest / 128);
	}
	return Buffer.from([...bytes, rest]);
}

/** A field that holds a text or another message. */
export function forkProtoField(
	number: number,
	content: Buffer | string,
): Buffer {
	const bytes = Buffer.from(content);
	return Buffer.concat([
		varintBytes(number * 8 + SIZED),
		varintBytes(bytes.length),
		bytes,
	]);
}

/** A field that holds `false`. */
export const forkProtoFalse = (number: number): Buffer =>
	Buffer.concat([varintBytes(number * 8 + VARINT), Buffer.from([0])]);

/** Copies a message, with other bytes in place of some of its fields. */
export function forkMapProto(
	message: Buffer,
	map: (field: ForkProtoField) => Buffer | null,
): Buffer {
	return Buffer.concat(
		forkReadProto(message).map((field) => map(field) ?? Buffer.alloc(0)),
	);
}

/** Adds fields to the inner messages at the end of these paths. The last value counts. */
export function forkExtendProto(
	message: Buffer,
	paths: number[][],
	fields: Buffer,
): Buffer {
	return forkMapProto(message, ({ number, bytes, content }) => {
		const inner = paths.flatMap(([first, ...rest]) =>
			first === number ? [rest] : [],
		);
		if (!inner.length) return bytes;
		return forkProtoField(
			number,
			inner.some((path) => !path.length)
				? Buffer.concat([content, fields])
				: forkExtendProto(content, inner, fields),
		);
	});
}
