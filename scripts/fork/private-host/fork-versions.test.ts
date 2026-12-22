import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentVersions, releaseTag } from "./runtime/versions.mjs";

test("the release tag comes from the package, then from its folder", () => {
	const root = mkdtempSync(join(tmpdir(), "fork-host-versions-"));
	try {
		const prefix = join(root, "desktop-v2.0.15-fork.abc1234-tx5");
		mkdirSync(join(prefix, "share"), { recursive: true });
		expect(releaseTag(prefix)).toBe("desktop-v2.0.15-fork.abc1234-tx5");
		writeFileSync(
			join(prefix, "share/release-tag"),
			"desktop-v2.0.16-fork.def5678-tx6\n",
		);
		expect(releaseTag(prefix)).toBe("desktop-v2.0.16-fork.def5678-tx6");
		expect(releaseTag(root)).toBeNull();
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("agent versions are read again only after ten minutes", async () => {
	let time = 0;
	const reads: string[] = [];
	const versions = agentVersions({
		now: () => time,
		read: async (command: string) => {
			reads.push(command);
			return command === "claude" ? "2.1.226" : null;
		},
	});
	expect(versions()).toEqual({ claude: null, codex: null });
	await Promise.resolve();
	await Promise.resolve();
	await Promise.resolve();
	expect(versions()).toEqual({ claude: "2.1.226", codex: null });
	expect(reads).toEqual(["claude", "codex"]);
	time = 10 * 60_000;
	versions();
	expect(reads).toHaveLength(4);
});
