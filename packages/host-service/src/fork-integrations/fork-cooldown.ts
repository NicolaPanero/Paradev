import { TRPCError } from "@trpc/server";
import type { HostDb } from "../db";
import type { ForkConnectionStore } from "./fork-store";

const DEFAULT_WAIT_MS = 60_000;
const MAX_WAIT_MS = 60 * 60_000;

/** The wait a rate-limited response asks for, if it names one. */
export function forkRetryAfterMs(
	headers: Headers,
	now = Date.now(),
): number | undefined {
	const after = headers.get("retry-after");
	if (after) {
		const seconds = Number(after);
		const wait = Number.isFinite(seconds)
			? seconds * 1000
			: Date.parse(after) - now;
		if (Number.isFinite(wait)) return Math.max(0, wait);
	}
	for (const prefix of ["x-ratelimit", "x-sentry-rate-limit"]) {
		const reset = Number(headers.get(`${prefix}-reset`) ?? Number.NaN);
		if (headers.get(`${prefix}-remaining`) === "0" && Number.isFinite(reset))
			return Math.max(0, reset * 1000 - now);
	}
	return undefined;
}

/** Holds back reads on an account while its service refuses more requests. */
export class ForkCooldown {
	private readonly until = new Map<string, number>();
	constructor(private readonly now: () => number = Date.now) {}

	async run<T>(
		connectionId: string,
		method: string,
		operation: () => Promise<T>,
	): Promise<T> {
		const wait = (this.until.get(connectionId) ?? 0) - this.now();
		if (wait > 0 && method === "GET")
			throw new TRPCError({
				code: "TOO_MANY_REQUESTS",
				message: `The service received too many requests. Next try in ${Math.ceil(wait / 1000)} s.`,
			});
		try {
			return await operation();
		} catch (error) {
			if (error instanceof TRPCError && error.code === "TOO_MANY_REQUESTS") {
				const { retryAfterMs = DEFAULT_WAIT_MS } = (error.cause ?? {}) as {
					retryAfterMs?: number;
				};
				this.until.set(
					connectionId,
					this.now() + Math.min(retryAfterMs, MAX_WAIT_MS),
				);
			}
			throw error;
		}
	}
}

const trackers = new WeakMap<HostDb, Map<string, ForkCooldown>>();
export function forkCooldown(store: ForkConnectionStore): ForkCooldown {
	const scopes = trackers.get(store.db) ?? new Map<string, ForkCooldown>();
	trackers.set(store.db, scopes);
	const tracker = scopes.get(store.scope) ?? new ForkCooldown();
	scopes.set(store.scope, tracker);
	return tracker;
}
