import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { forkBotClient, forkBotLauncher } from "./fork-bot-client";

const folders: string[] = [];
afterEach(() => {
	for (const folder of folders.splice(0))
		rmSync(folder, { recursive: true, force: true });
});
function files(contents: Record<string, string | Buffer>) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "bot-client-")));
	folders.push(root);
	for (const [name, content] of Object.entries(contents)) {
		mkdirSync(dirname(join(root, name)), { recursive: true });
		writeFileSync(join(root, name), content);
	}
	return (name: string) => join(root, name);
}

const NATIVE = Buffer.from("cffaedfe0c000001", "hex");
const NODE_SCRIPT = "#!/usr/bin/env node\n";

test("the script that npm installs leads to the native client in its package", async () => {
	const name = `@openai/codex-darwin-${process.arch}`;
	const target = `${process.arch === "arm64" ? "aarch64" : "x86_64"}-apple-darwin`;
	const native = `npm/node_modules/${name}/vendor/${target}/bin/codex`;
	const script = "npm/node_modules/@openai/codex/bin/codex.js";
	const at = files({
		[script]: NODE_SCRIPT,
		[`npm/node_modules/${name}/package.json`]: "{}",
		[native]: NATIVE,
		"alone/codex.js": NODE_SCRIPT,
	});
	expect((await forkBotClient("codex", at(script)))?.command).toBe(at(native));
	expect(await forkBotClient("codex", at("alone/codex.js"))).toBeNull();
});

test("Codex can start the programs of its own package", async () => {
	const at = files({
		"package/codex-package.json": "{}",
		"package/bin/codex": NATIVE,
		"package/bin/codex-code-mode-host": NATIVE,
		"package/codex-path/rg": NATIVE,
		"package/other/tool": NATIVE,
	});
	expect(
		(await forkBotClient("codex", at("package/bin/codex")))?.paths,
	).toEqual([
		at("package/bin/codex"),
		at("package/bin"),
		at("package/codex-path"),
	]);
});

test("a launcher script of Claude can start the installed versions", async () => {
	const at = files({ claude: "#!/bin/sh\n", "versions/1.0.0": NATIVE });
	expect(await forkBotClient("claude", at("claude"), at("versions"))).toEqual({
		command: at("claude"),
		args: [],
		paths: [at("claude"), at("versions")],
	});
});

test("Cursor starts with the Node that is next to its script", async () => {
	const version = {
		"1/cursor-agent": "#!/usr/bin/env bash\n",
		"1/index.js": "",
		"1/node": NATIVE,
	};
	const at = files({ ...version, "1/rg": NATIVE });
	expect(await forkBotClient("cursor-agent", at("1/cursor-agent"))).toEqual({
		command: at("1/node"),
		args: [at("1/index.js"), "--trust"],
		paths: [at("1/rg")],
		interpreted: at("1"),
	});
	const incomplete = files(version)("1/cursor-agent");
	expect(await forkBotClient("cursor-agent", incomplete)).toBeNull();
});

test.skipIf(process.platform !== "darwin")(
	"the client reads its token once, and finds nothing else about it",
	() => {
		const at = files({ token: "fixture-token" });
		const probe = spawnSync(
			forkBotLauncher(),
			["-c", "env; echo; cat <&3; echo; cat <&3"],
			{
				env: {
					PARADEV_BOT_CLIENT: "/bin/sh",
					PARADEV_BOT_SANDBOX: "(version 1) (allow default)",
					PARADEV_BOT_TOKEN_FILE: at("token"),
				},
				encoding: "utf8",
			},
		);
		expect(probe.stdout, probe.stderr).toEndWith("\n\nfixture-token\n");
		expect(probe.stdout.split("fixture-token")).toHaveLength(2);
		expect(probe.stdout).not.toContain("PARADEV_BOT");
	},
);
