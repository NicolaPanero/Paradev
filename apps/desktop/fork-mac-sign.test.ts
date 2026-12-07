import { afterEach, expect, mock, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const calls: Record<string, unknown>[] = [];
mock.module("@electron/osx-sign", () => ({
	signAsync: async (options: Record<string, unknown>) => {
		calls.push(options);
	},
}));
const { forkMacSign } = await import("./fork-mac-sign");

const signOptions = { app: "/tmp/Paradev++.app", platform: "darwin" } as never;
const env = {
	p12: process.env.SUPERSET_FORK_MAC_SIGNING_P12,
	password: process.env.SUPERSET_FORK_MAC_SIGNING_PASSWORD,
};
afterEach(() => {
	calls.length = 0;
	for (const [name, value] of [
		["SUPERSET_FORK_MAC_SIGNING_P12", env.p12],
		["SUPERSET_FORK_MAC_SIGNING_PASSWORD", env.password],
	] as const)
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});

function selfSignedP12(password: string) {
	const dir = mkdtempSync(join(tmpdir(), "fork-mac-sign-test-"));
	try {
		writeFileSync(
			join(dir, "cert.cnf"),
			"[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=Not the fork\n[ext]\nbasicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n",
		);
		execFileSync(
			"openssl",
			[
				"req",
				"-x509",
				"-newkey",
				"rsa:2048",
				"-nodes",
				"-keyout",
				join(dir, "key.pem"),
				"-out",
				join(dir, "cert.pem"),
				"-days",
				"1",
				"-config",
				join(dir, "cert.cnf"),
			],
			{ stdio: "ignore" },
		);
		execFileSync("openssl", [
			"pkcs12",
			"-export",
			"-inkey",
			join(dir, "key.pem"),
			"-in",
			join(dir, "cert.pem"),
			"-out",
			join(dir, "cert.p12"),
			"-passout",
			`pass:${password}`,
			"-keypbe",
			"PBE-SHA1-3DES",
			"-certpbe",
			"PBE-SHA1-3DES",
			"-macalg",
			"sha1",
		]);
		return readFileSync(join(dir, "cert.p12")).toString("base64");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("without the fork's certificate the app is signed ad hoc", async () => {
	delete process.env.SUPERSET_FORK_MAC_SIGNING_P12;
	await forkMacSign(signOptions, undefined as never);
	expect(calls).toEqual([{ ...signOptions, identity: "-" }]);
});

test.skipIf(process.platform !== "darwin")(
	"a certificate that is not the fork's is refused instead of resetting permissions",
	async () => {
		process.env.SUPERSET_FORK_MAC_SIGNING_P12 = selfSignedP12("test");
		process.env.SUPERSET_FORK_MAC_SIGNING_PASSWORD = "test";
		await expect(forkMacSign(signOptions, undefined as never)).rejects.toThrow(
			"not the fork's signing certificate",
		);
		expect(calls).toEqual([]);
	},
);
