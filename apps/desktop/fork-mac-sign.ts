import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { signAsync } from "@electron/osx-sign";
import type { Configuration } from "electron-builder";

type MacSign = Extract<
	NonNullable<NonNullable<Configuration["mac"]>["sign"]>,
	(...args: never[]) => unknown
>;

/**
 * SHA-1 of the fork's self-signed code signing certificate. macOS ties
 * privacy permissions and keychain access to the designated requirement; an
 * ad hoc signature makes that the build's own hash, so every update asks
 * again, while this certificate keeps it the same across releases. A new
 * certificate resets them once for everyone.
 */
export const FORK_MAC_SIGNING_CERT_SHA1 =
	"5B787D174809CA7C332FA532D5A28B116B08028B";

const execFileAsync = promisify(execFile);
async function security(...args: string[]) {
	return (await execFileAsync("/usr/bin/security", args)).stdout;
}

/**
 * Signs with the certificate in SUPERSET_FORK_MAC_SIGNING_P12 (base64) and
 * SUPERSET_FORK_MAC_SIGNING_PASSWORD, from a throwaway keychain since the
 * certificate is not trusted. Without them the build stays ad hoc.
 */
export const forkMacSign: MacSign = async (options) => {
	const p12 = process.env.SUPERSET_FORK_MAC_SIGNING_P12;
	if (!p12) {
		console.warn(
			"[fork-mac-sign] no signing certificate: ad hoc signature, macOS will ask for permissions again after this update",
		);
		await signAsync({ ...options, identity: "-" });
		return;
	}
	const dir = mkdtempSync(join(tmpdir(), "fork-mac-sign-"));
	const keychain = join(dir, "signing.keychain-db");
	const keychainPassword = randomBytes(24).toString("hex");
	const p12Path = join(dir, "signing.p12");
	try {
		writeFileSync(p12Path, Buffer.from(p12, "base64"), { mode: 0o600 });
		await security("create-keychain", "-p", keychainPassword, keychain);
		await security("set-keychain-settings", keychain);
		await security("unlock-keychain", "-p", keychainPassword, keychain);
		await security(
			"import",
			p12Path,
			"-k",
			keychain,
			"-P",
			process.env.SUPERSET_FORK_MAC_SIGNING_PASSWORD ?? "",
			"-T",
			"/usr/bin/codesign",
		);
		await security(
			"set-key-partition-list",
			"-S",
			"apple-tool:,apple:",
			"-s",
			"-k",
			keychainPassword,
			keychain,
		);
		const identities = await security(
			"find-identity",
			"-p",
			"codesigning",
			keychain,
		);
		if (!identities.includes(FORK_MAC_SIGNING_CERT_SHA1))
			throw new Error(
				"SUPERSET_FORK_MAC_SIGNING_P12 is not the fork's signing certificate",
			);
		await signAsync({
			...options,
			identity: FORK_MAC_SIGNING_CERT_SHA1,
			identityValidation: false,
			keychain,
		});
	} finally {
		try {
			await security("delete-keychain", keychain);
		} catch {}
		rmSync(dir, { recursive: true, force: true });
	}
};
