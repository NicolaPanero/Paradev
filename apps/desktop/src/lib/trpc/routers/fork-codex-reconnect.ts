import { execFile, spawn } from "node:child_process";
import { stripVTControlCharacters } from "node:util";
import { z } from "zod";
import { sshTarget } from "./fork-private-host-ssh-code";

export function openLoginBrowser(
	url: string,
	fallback: (url: string) => Promise<void>,
) {
	if (process.platform !== "darwin") return fallback(url);
	return new Promise<void>((resolve, reject) => {
		execFile("/usr/bin/open", ["-a", "Google Chrome", url], (error) => {
			if (error) void fallback(url).then(resolve, reject);
			else resolve();
		});
	});
}

export const reconnectInput = z.object({
	id: z.string().uuid(),
	hostUrl: z.string().url(),
	selection: z
		.string()
		.regex(/^\/home\/[a-zA-Z0-9._-]+\/\.codex-[a-zA-Z0-9._-]+$/),
});

export function loginArguments(
	input: z.infer<typeof reconnectInput>,
	pairedUrl?: string,
) {
	const { hostUrl, selection } = reconnectInput.parse(input);
	const { hostname } = new URL(hostUrl);
	if (
		hostUrl !== pairedUrl ||
		!/^[a-z0-9-]+[.][a-z0-9.-]+[.]ts[.]net$/.test(hostname)
	)
		throw Error("Unknown private host");
	const alias = sshTarget.parse(hostname.split(".")[0]);
	const command = [
		"set -eu",
		`name=$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')`,
		`test "$name" = "${hostname}"`,
		`u=$(ps -eo user:64=,args= | awk '/share\\/private-host\\/server\\.mjs serve/ && !/awk/ {print $1; exit}')`,
		'test -n "$u"',
		`set -- sh -c 'test "$HOME/${selection.split("/").at(-1)}" = "$1" && test -d "$1" || exit 1; export CODEX_HOME="$1" PATH="$HOME/.local/bin:$PATH"; exec timeout 300 codex login' sh "${selection}"`,
		'if [ "$u" = "$(id -un)" ]; then exec "$@"; fi',
		'exec sudo -n -H -u "$u" "$@"',
	].join("\n");
	return [
		"-tt",
		"-o",
		"BatchMode=yes",
		"-o",
		"ConnectTimeout=10",
		"-o",
		"ExitOnForwardFailure=yes",
		"-o",
		"ControlPath=none",
		"-L",
		"127.0.0.1:1455:127.0.0.1:1455",
		alias,
		command,
	];
}

export function authorizationLink(line: string) {
	const link = stripVTControlCharacters(line).trim();
	if (!URL.canParse(link)) return null;
	const url = new URL(link);
	if (
		url.origin !== "https://auth.openai.com" ||
		url.pathname !== "/oauth/authorize" ||
		url.username ||
		url.password
	)
		return null;
	const redirects = url.searchParams.getAll("redirect_uri");
	if (
		redirects.length !== 1 ||
		!/^http:\/\/(?:127\.0\.0\.1|localhost):1455\/auth\/callback$/.test(
			redirects[0] ?? "",
		)
	)
		return null;
	return url.href;
}

let active: { id: string; stop: () => void } | undefined;
export function stopCodexReconnect(id?: string) {
	if (active && (!id || id === active.id)) active.stop();
}

export async function reconnectCodex(
	input: z.infer<typeof reconnectInput>,
	pairedUrl: string | undefined,
	open: (url: string) => Promise<void>,
) {
	const args = loginArguments(input, pairedUrl);
	if (active) throw Error("Login already running");
	const child = spawn(
		process.platform === "win32" ? "ssh" : "/usr/bin/ssh",
		args,
		{ stdio: ["ignore", "pipe", "ignore"] },
	);
	let opened = false;
	let stopped = false;
	const stop = () => {
		stopped = true;
		child.kill();
	};
	active = { id: input.id, stop };
	let timer = setTimeout(stop, 25000);
	try {
		let buffer = "";
		child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
			if (opened || stopped) return;
			buffer += chunk;
			if (buffer.length > 32768) return stop();
			const lines = buffer.split("\n");
			buffer = lines.pop() ?? "";
			for (const line of lines) {
				const url = authorizationLink(line);
				if (!url) continue;
				opened = true;
				clearTimeout(timer);
				timer = setTimeout(stop, 300000);
				void open(url).catch(stop);
				break;
			}
		});
		const success = await new Promise<boolean>((resolve) => {
			child.once("error", () => resolve(false));
			child.once("close", (code) => resolve(code === 0));
		});
		if (!success || !opened || stopped) throw Error("Remote sign-in failed");
	} finally {
		clearTimeout(timer);
		active = undefined;
	}
}
