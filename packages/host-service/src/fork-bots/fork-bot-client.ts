import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
	closeSync,
	existsSync,
	mkdirSync,
	openSync,
	readSync,
	realpathSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { resolveAppHomeDir } from "@superset/agent-setup";
import type { ForkBotAgent } from "@superset/shared/fork-integrations";

/**
 * The programs that a protected agent can start. macOS lets any program read the
 * environment of the user's other processes, with their secrets, and no sandbox rule
 * stops that. So a tool that can make system calls (perl, python, ruby, osascript,
 * a compiled file) must stay out of this list.
 */
const TOOLS = {
	"/bin":
		"[ bash cat chmod cp dash date dd echo ed expr hostname ln ls mkdir mv pwd realpath rm rmdir sh sleep test unlink zsh",
	"/usr/bin":
		"awk base64 basename bc bzcat bzip2 cksum cmp col column comm cut diff diff3 diffstat dirname du egrep env expand false fgrep file find fmt fold getconf getopt grep gunzip gzcat gzip head hexdump iconv id join jot jq look mktemp nl od paste patch pathchk plutil pr printenv printf readlink rev rs sed seq sort split stat sum sw_vers tail tar tee time timeout touch tr true truncate tsort tty uname unexpand uniq unvis unzip uudecode uuencode uuidgen vis wc which whoami xargs xmllint xxd yes zcat zgrep zip zipinfo",
	"/usr/libexec": "path_helper",
};

export function forkBotTools(): string[] {
	return Object.entries(TOOLS)
		.flatMap(([dir, names]) => names.split(" ").map((name) => join(dir, name)))
		.filter((file) => existsSync(file));
}

const MACHINE = process.arch === "arm64" ? "aarch64" : "x86_64";
const PACKAGED = {
	claude: [`@anthropic-ai/claude-code-darwin-${process.arch}`, "claude"],
	codex: [
		`@openai/codex-darwin-${process.arch}`,
		`vendor/${MACHINE}-apple-darwin/bin/codex`,
	],
	grok: [
		`@xai-official/grok-darwin-${process.arch}`,
		`bin/grok-macos-${MACHINE}`,
	],
} as const;

export interface ForkBotClient {
	command: string;
	/** What comes before the arguments of the launch. */
	args: string[];
	/** The files and folders of the client that can be started. */
	paths: string[];
	/** The folder of a `command` that runs any script. */
	interpreted?: string;
}

function start(file: string): Buffer {
	const bytes = Buffer.alloc(64);
	const fd = openSync(file, "r");
	try {
		return bytes.subarray(0, readSync(fd, bytes));
	} finally {
		closeSync(fd);
	}
}

const isNative = (file: string) =>
	/^(cffaedfe|cafebabe)/.test(start(file).toString("hex"));

const isShellScript = (file: string) =>
	/^#!\s*(\/usr\/bin\/env\s+|\/bin\/|\/usr\/bin\/)(ba|da|z)?sh\b/.test(
		start(file).toString("latin1"),
	);

/** npm installs a Node script in front of the native client. */
function packaged(agent: keyof typeof PACKAGED, script: string): string | null {
	const [name, inside] = PACKAGED[agent];
	try {
		const root = createRequire(script).resolve(`${name}/package.json`);
		return realpathSync(join(dirname(root), inside));
	} catch {
		return null;
	}
}

/** Codex starts more programs of its own, which are next to it or in its package. */
function codexPaths(native: string): string[] {
	let root = dirname(native);
	const beside = join(root, "codex-code-mode-host");
	for (let level = 0; level < 5; level++, root = dirname(root))
		if (existsSync(join(root, "codex-package.json")))
			return [native, join(root, "bin"), join(root, "codex-path")].filter(
				(path) => existsSync(path),
			);
	return [native, ...(existsSync(beside) ? [beside] : [])];
}

/**
 * With these flags the Node of Cursor cannot load a module from the home of the agent
 * or call the system. Node stops at a flag that it does not know.
 */
const NODE_FLAGS = [
	"--disable-sigusr1",
	"--no-global-search-paths",
	"--no-experimental-ffi",
];

const knows = (node: string, flag: string) =>
	promisify(execFile)(node, [flag, "--version"], { env: {} }).then(
		() => true,
		() => false,
	);

/** Cursor is a script with a Node of its own next to it. */
async function cursorClient(script: string): Promise<ForkBotClient | null> {
	const folder = dirname(script);
	const node = join(folder, "node");
	const main = join(folder, "index.js");
	const search = join(folder, "rg");
	if (![main, node, search].every(existsSync) || !isNative(node)) return null;
	const known = await Promise.all(NODE_FLAGS.map((flag) => knows(node, flag)));
	return {
		command: node,
		args: [...NODE_FLAGS.filter((_, at) => known[at]), main, "--trust"],
		paths: [search],
		interpreted: folder,
	};
}

/** The native client of an agent, or null when there is only a script that needs Node. */
export async function forkBotClient(
	agent: ForkBotAgent,
	binary: string,
	versions?: string,
): Promise<ForkBotClient | null> {
	const file = realpathSync(binary);
	if (agent === "cursor-agent") return cursorClient(file);
	if (!isNative(file) && isShellScript(file))
		return {
			command: file,
			args: [],
			paths: [file, ...(versions && existsSync(versions) ? [versions] : [])],
		};
	const native = isNative(file) ? file : packaged(agent, file);
	if (!native) return null;
	return {
		command: native,
		args: [],
		paths: agent === "codex" ? codexPaths(native) : [native],
	};
}

/**
 * Starts the client in the sandbox. A token goes through a pipe, which can be read
 * only once: the environment and the files of the sandbox are open to its commands.
 */
const LAUNCHER = `#!/bin/bash -p
client=$PARADEV_BOT_CLIENT
sandbox=$PARADEV_BOT_SANDBOX
if [ -n "$PARADEV_BOT_TOKEN_FILE" ]; then
  exec 3< <(/bin/cat "$PARADEV_BOT_TOKEN_FILE")
  export CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR=3
fi
unset PARADEV_BOT_CLIENT PARADEV_BOT_SANDBOX PARADEV_BOT_TOKEN_FILE ELECTRON_RUN_AS_NODE
exec /usr/bin/sandbox-exec -p "$sandbox" "$client" "$@"
`;

/** Lives outside of every folder that a protected agent can write. */
export function forkBotLauncher(): string {
	const dir = join(resolveAppHomeDir(), "fork", "bot-launcher");
	const id = createHash("sha256").update(LAUNCHER).digest("hex").slice(0, 16);
	const file = join(dir, id);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const temp = join(dir, randomUUID());
	writeFileSync(temp, LAUNCHER, { mode: 0o700, flag: "wx" });
	renameSync(temp, file);
	return file;
}
