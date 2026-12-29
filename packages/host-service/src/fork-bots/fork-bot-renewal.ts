import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { getToolEnvironment } from "../terminal/clean-shell-env";

const RENEW_BEFORE_MS = 5 * 60_000;
const AGAIN_MS = 60_000;
const TIMEOUT_MS = 30_000;
const run = promisify(execFile);
const recent = new Map<string, { at: number; done: Promise<void> }>();

/**
 * Only the official client renews a sign-in, because each renewal replaces the last
 * one. The caller reads the sign-in again, so a failure needs no report.
 */
export function forkRenewOnce(
	signIn: string,
	renew: () => Promise<unknown>,
): Promise<void> {
	const last = recent.get(signIn);
	if (last && Date.now() - last.at < AGAIN_MS) return last.done;
	const done = renew().then(
		() => undefined,
		() => undefined,
	);
	recent.set(signIn, { at: Date.now(), done });
	return done;
}

/** What a JSON Web Token says about its user and its end. */
export function forkTokenClaims(
	token: unknown,
): { sub?: unknown; exp?: unknown } | null {
	try {
		return JSON.parse(
			Buffer.from(String(token).split(".")[1] ?? "", "base64url").toString(),
		);
	} catch {
		return null;
	}
}

export interface ForkSignIn {
	authorization: string;
	/** Not a number when nobody knows. */
	endsAtMs: number;
}

/** Reads a sign-in, and first renews one that ends or that the provider refused. */
export async function forkFreshSignIn<T extends ForkSignIn>(
	read: () => Promise<T>,
	renew: () => Promise<void>,
	rejected?: string,
): Promise<T> {
	const current = await read();
	const ends = current.endsAtMs - Date.now() < RENEW_BEFORE_MS;
	if (!ends && current.authorization !== rejected) return current;
	await renew();
	return read();
}

/** Many clients renew their sign-in with any command that needs it. */
export async function forkRunClient(
	binary: string,
	args: string[],
	env: NodeJS.ProcessEnv = {},
): Promise<void> {
	await run(binary, args, {
		cwd: tmpdir(),
		env: { ...(await getToolEnvironment()), ...env },
		timeout: TIMEOUT_MS,
	});
}
