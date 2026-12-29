import { expect, test } from "bun:test";
import type { AdapterEvent } from "@superset/chat-runtime";
import { forkInertText } from "./fork-bot-text";

const item = (fields: object) =>
	({
		kind: "item",
		turnId: "turn",
		item: { id: "a", kind: "agent_message", completedAtMs: 1, ...fields },
	}) as AdapterEvent;
const fragment = (append: string) =>
	({ kind: "delta", delta: { type: "text", itemId: "a", append } }) as const;
const shown = (text: string) => {
	const event = forkInertText()(item({ text }));
	return event.kind === "item" ? event.item.text : null;
};

test("images in a reply stay text, and the rest does not change", () => {
	for (const [text, safe] of [
		["![a](https://x.invalid)", "! [a](https://x.invalid)"],
		["![[a](https://x.invalid)", "! [[a](https://x.invalid)"],
		["<IMG src=x> <image src=x>", "< IMG src=x> < image src=x>"],
		["<[img src=x> <i[ma[ge src=x>", "< [img src=x> < i[ma[ge src=x>"],
	] as const)
		expect(shown(text)).toBe(safe);
	const plain =
		"Done! [Issue](https://x.invalid), `a < b`, <i>\n```ts\nif (!a[0]) b<T[]>();\n```";
	expect(shown(plain)).toBe(plain);
});

test("a reply stays safe while it arrives in pieces of any size", () => {
	const text = "Hi! ![a](x) <img src=x> <i[mage src=x> <i>a</i>\nThe end";
	for (let size = 1; size < 12; size++) {
		const inert = forkInertText();
		inert(item({ completedAtMs: undefined, text: "" }));
		let seen = "";
		for (let at = 0; at < text.length; at += size) {
			const event = inert(fragment(text.slice(at, at + size)));
			if (event.kind === "delta") seen += event.delta.append;
			expect(shown(seen)).toBe(seen);
		}
		expect(seen).toBe(shown(text) as string);
	}
});

test("a piece goes on where the open message stopped", () => {
	const inert = forkInertText();
	const open = inert(item({ completedAtMs: undefined, text: "See !" }));
	expect(open).toMatchObject({ item: { text: "See " } });
	expect(inert(fragment("[a](x)"))).toMatchObject({
		delta: { append: "! [a](x)" },
	});
});

test("tool results and plans are covered, and what a tool got is not changed", () => {
	const image = "![a](x)";
	const safe = "! [a](x)";
	const raw = { rawInput: { text: image }, title: image };
	const diff = { type: "diff", path: "a", newText: image };
	expect(
		forkInertText()(
			item({
				...raw,
				summary: image,
				markdown: image,
				content: [{ type: "text", text: image }, diff],
				entries: [{ text: image }],
			}),
		),
	).toMatchObject({
		item: {
			...raw,
			summary: safe,
			markdown: safe,
			content: [{ text: safe }, diff],
			entries: [{ text: safe }],
		},
	});
});
