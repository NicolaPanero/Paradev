import { expect, test } from "bun:test";
import {
	pairingCodeOverSsh,
	REMOTE_PAIR_COMMAND,
} from "./fork-private-host-ssh-code";

const code = "a".repeat(43);

test("runs the pairing command over ssh and returns the last code line", async () => {
	const calls: string[][] = [];
	const result = await pairingCodeOverSsh(
		" ubuntu@alwaysfree ",
		async (_, args) => {
			calls.push(args);
			return { stdout: `banner\n${"b".repeat(43)}x\n${code}\n`, stderr: "" };
		},
	);
	expect(result).toBe(code);
	expect(calls).toEqual([
		[
			"-o",
			"BatchMode=yes",
			"-o",
			"ConnectTimeout=10",
			"ubuntu@alwaysfree",
			REMOTE_PAIR_COMMAND,
		],
	]);
});

test("rejects option-like targets and output without a code", async () => {
	const exec = async () => ({ stdout: "Permission denied\n", stderr: "" });
	await expect(pairingCodeOverSsh("-oProxyCommand=x", exec)).rejects.toThrow();
	await expect(pairingCodeOverSsh("host;rm", exec)).rejects.toThrow();
	await expect(pairingCodeOverSsh("alwaysfree", exec)).rejects.toThrow(
		"The host did not return a pairing code",
	);
});
