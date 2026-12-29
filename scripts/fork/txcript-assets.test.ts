import { expect, test } from "bun:test";
import { checkPinnedArchive, txcriptAssets } from "./txcript-assets";
import { sha256, tag } from "./txcript-version.json";

test("Windows uses native zipped tools and macOS retains its archive format", () => {
	expect(txcriptAssets("win32", "x64")).toEqual({
		target: "x86_64-pc-windows-msvc",
		extension: "zip",
		executable: ".exe",
	});
	expect(txcriptAssets("darwin", "arm64").extension).toBe("tar.gz");
	expect(() => txcriptAssets("win32", "arm64")).toThrow("Unsupported");
});

test("the pinned release rejects substituted archives", () => {
	for (const [name, digest] of Object.entries(sha256)) {
		expect(() => checkPinnedArchive(tag, name, digest)).not.toThrow();
		expect(() => checkPinnedArchive(tag, name, "changed")).toThrow(
			"Unverified",
		);
	}
});
