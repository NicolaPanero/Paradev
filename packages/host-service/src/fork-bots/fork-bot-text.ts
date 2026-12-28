import type { AdapterEvent } from "@superset/chat-runtime";

/** A chat loads an image without a click. It can drop a `[` that has no end. */
const IMAGE = /!(?=\[)|<(?=\[*i\[*m\[*(?:g|a\[*g\[*e))/gi;
/** The end of a fragment that the next one can turn into an image. */
const UNFINISHED = /(?:!|<[[imag]*)$/i;

const MARKDOWN = new Set(["text", "summary", "markdown"]);
const RAW = new Set(["rawInput", "rawOutput"]);

const inert = (text: string) => text.replace(IMAGE, "$& ");

function inertFields(value: unknown, isMarkdown = false): unknown {
	if (typeof value === "string") return isMarkdown ? inert(value) : value;
	if (Array.isArray(value)) return value.map((entry) => inertFields(entry));
	if (!value || typeof value !== "object") return value;
	return Object.fromEntries(
		Object.entries(value).map(([key, entry]) => [
			key,
			RAW.has(key) ? entry : inertFields(entry, MARKDOWN.has(key)),
		]),
	);
}

/** The images in the words of a protected agent stay text, or an address could carry data out. */
export function forkInertText(): (event: AdapterEvent) => AdapterEvent {
	const held = new Map<string, string>();
	const finished = (id: string, text: string) => {
		const rest = text.match(UNFINISHED)?.[0] ?? "";
		held.set(id, rest);
		return text.slice(0, text.length - rest.length);
	};
	return (event) => {
		if (event.kind === "delta" && event.delta.type === "text") {
			const { itemId, append } = event.delta;
			const text = finished(itemId, (held.get(itemId) ?? "") + append);
			return { ...event, delta: { ...event.delta, append: inert(text) } };
		}
		if (event.kind !== "item") return event;
		let { item } = event;
		held.delete(item.id);
		if (item.completedAtMs === undefined && typeof item.text === "string")
			item = { ...item, text: finished(item.id, item.text) } as typeof item;
		return { ...event, item: inertFields(item) as typeof item };
	};
}
