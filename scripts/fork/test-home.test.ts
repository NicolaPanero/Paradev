import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isolateForkTestHome } from "./test-home";

test("the test process starts with a temporary OS home and no agent profile", () => {
	const root = mkdtempSync(join(tmpdir(), "fork-home-"));
	try {
		const env = isolateForkTestHome(root, {
			...process.env,
			CODEX_HOME: "original",
			CLAUDE_CONFIG_DIR: "original",
			OPENAI_API_KEY: "fixture",
		});
		const child = Bun.spawnSync(
			[
				process.execPath,
				"-e",
				'import { homedir } from "node:os"; console.log(JSON.stringify([homedir(),process.env.CODEX_HOME,process.env.CLAUDE_CONFIG_DIR,process.env.OPENAI_API_KEY]))',
			],
			{ env, cwd: root },
		);
		expect(child.exitCode).toBe(0);
		expect(JSON.parse(child.stdout.toString())).toEqual([
			join(root, "user"),
			null,
			null,
			null,
		]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
