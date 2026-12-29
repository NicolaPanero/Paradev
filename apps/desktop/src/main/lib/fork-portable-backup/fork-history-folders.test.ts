import { afterEach, beforeEach, expect, test } from "bun:test";
import {
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	readlinkSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renameHistoryFolder } from "./fork-history-folders";

let directory: string;
beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), "fork-history-"));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

function folder(name: string, content = name) {
	mkdirSync(join(directory, name));
	writeFileSync(join(directory, name, "chat.jsonl"), content);
}

const link = (name: string, target: string) =>
	symlinkSync(target, join(directory, name));

const layout = () =>
	Object.fromEntries(
		readdirSync(directory).map((name) => {
			const path = join(directory, name);
			return [
				name,
				lstatSync(path).isSymbolicLink()
					? `-> ${readlinkSync(path)}`
					: "folder",
			];
		}),
	);

const chat = (name: string) =>
	readFileSync(join(directory, name, "chat.jsonl"), "utf8");

test("the folder takes the new name and the old name still leads to it", async () => {
	folder("old");
	await renameHistoryFolder(directory, "old", "new");
	expect(layout()).toEqual({ old: "-> new", new: "folder" });
	expect(chat("old")).toBe("old");
});

test("a second move follows the link that the first one left", async () => {
	folder("first");
	link("second", "first");
	await renameHistoryFolder(directory, "second", "third");
	expect(layout()).toEqual({
		first: "-> third",
		second: "-> first",
		third: "folder",
	});
	expect(chat("second")).toBe("first");
});

test("going back to the first path makes it the folder again", async () => {
	folder("second");
	link("first", "second");
	await renameHistoryFolder(directory, "second", "first");
	expect(layout()).toEqual({ first: "folder", second: "-> first" });
	expect(chat("first")).toBe("second");
});

test("a new name with its own conversations is left alone", async () => {
	folder("old");
	folder("new");
	await renameHistoryFolder(directory, "old", "new");
	expect(layout()).toEqual({ old: "folder", new: "folder" });
	expect(chat("new")).toBe("new");
});

test("a link that leads nowhere gives no link to the new name", async () => {
	link("old", "gone");
	await renameHistoryFolder(directory, "old", "new");
	expect(layout()).toEqual({ old: "-> gone" });
});

test("a broken link at the new name gives way to the conversations", async () => {
	folder("old");
	link("new", "gone");
	await renameHistoryFolder(directory, "old", "new");
	expect(layout()).toEqual({ old: "-> new", new: "folder" });
});
