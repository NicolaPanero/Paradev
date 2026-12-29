import { execFile } from "node:child_process";
import { z } from "zod";

export const sshTarget = z
	.string()
	.trim()
	.regex(/^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9][A-Za-z0-9._-]*$/);

export const REMOTE_PAIR_COMMAND = [
	"b=.local/opt/paradev-private-host/current/bin/paradev-private-host",
	`u=$(ps -eo user:64=,args= | awk '/share\\/private-host\\/server\\.mjs serve/ && !/awk/ {print $1; exit}')`,
	'if [ -z "$u" ] || [ "$u" = "$(id -un)" ]; then exec "$HOME/$b" pair; fi',
	`exec sudo -n -H -u "$u" sh -c 'exec "$HOME/$0" pair' "$b"`,
].join("\n");

type Run = (
	file: string,
	args: string[],
) => Promise<{ stdout: string; stderr: string }>;

const run: Run = (file, args) =>
	new Promise((resolve, reject) =>
		execFile(
			file,
			args,
			{ timeout: 20000, maxBuffer: 65536 },
			(error, stdout, stderr) =>
				error
					? reject(Object.assign(error, { stderr: String(stderr) }))
					: resolve({ stdout: String(stdout), stderr: String(stderr) }),
		),
	);

export async function pairingCodeOverSsh(target: string, exec: Run = run) {
	const destination = sshTarget.parse(target);
	const ssh = process.platform === "win32" ? "ssh" : "/usr/bin/ssh";
	const { stdout } = await exec(ssh, [
		"-o",
		"BatchMode=yes",
		"-o",
		"ConnectTimeout=10",
		destination,
		REMOTE_PAIR_COMMAND,
	]);
	const code = stdout
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => /^[\w-]{43}$/.test(line))
		.pop();
	if (!code) throw Error("The host did not return a pairing code");
	return code;
}
