import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { resolveAppHomeDir } from "@superset/agent-setup";
import { localClaudeToken } from "../trpc/router/usage/local-claude-token";
import { readApiBillingFingerprint } from "../trpc/router/usage/profiles";

/**
 * A browser sign-in of Claude is for its official client only. So the user gives the
 * protected bots a token for the same account, once, with `claude setup-token`.
 */
export interface ForkClaudeAccess {
	/** Where the token is. */
	file: string;
	/** The organization that Claude names in its answers to this account. */
	organization: string;
}

/** Where the token goes, or why this account cannot have one. */
async function accessOf(
	selection: string | null,
): Promise<ForkClaudeAccess | "api_key" | "signed_out"> {
	if (selection && (await readApiBillingFingerprint(selection, "claude")))
		return "api_key";
	try {
		const { oauthAccount } = JSON.parse(
			await readFile(join(selection ?? homedir(), ".claude.json"), "utf8"),
		);
		const { accountUuid, organizationUuid } = oauthAccount;
		if (!accountUuid || !organizationUuid) return "signed_out";
		const id = createHash("sha256")
			.update(JSON.stringify([accountUuid, organizationUuid]))
			.digest("hex");
		return {
			file: join(resolveAppHomeDir(), "fork", "bot-claude", id),
			organization: String(organizationUuid),
		};
	} catch {
		return "signed_out";
	}
}

/** `selection` is the folder of the account, or null for the default one. */
export async function forkClaudeAccess(selection: string | null) {
	const access = await accessOf(selection);
	return typeof access === "object" && existsSync(access.file) ? access : null;
}

/** `token`: the account was added with a token, so it needs no authorization. */
export async function forkClaudeAccessState(selection: string | null) {
	if (selection && (await localClaudeToken(selection))) return "token";
	const access = await accessOf(selection);
	if (typeof access === "string") return access;
	return existsSync(access.file) ? "allowed" : "needed";
}

export async function forkAllowClaude(
	selection: string | null,
	token: string,
): Promise<boolean> {
	const access = await accessOf(selection);
	if (typeof access === "string") return false;
	await mkdir(dirname(access.file), { recursive: true, mode: 0o700 });
	const next = `${access.file}.${randomUUID()}`;
	await writeFile(next, token, { mode: 0o600, flag: "wx" });
	await rename(next, access.file);
	return true;
}

export async function forkForgetClaude(selection: string | null) {
	const access = await accessOf(selection);
	if (typeof access === "object") await rm(access.file, { force: true });
}
