import type {
	ForkConnection,
	ForkServiceAvailability,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import type { HostDb } from "../db";
import type { ForkApi } from "./fork-api";
import type { ForkConnectionStore } from "./fork-store";

const RECHECK_MS = 10 * 60_000;
const checks = new WeakMap<HostDb, Map<string, number>>();

async function recheck(api: ForkApi, { id }: ForkConnection): Promise<void> {
	const { db, scope } = api.store;
	const last = checks.get(db) ?? new Map<string, number>();
	checks.set(db, last);
	const key = `${scope}:${id}`;
	if (Date.now() - (last.get(key) ?? 0) < RECHECK_MS) return;
	last.set(key, Date.now());
	await api.verify(id).catch(() => {});
}

/**
 * Keeps the state of an account true while the app uses it. One refused
 * request can also be a missing permission, so the request that connected the
 * account decides if the login is still good.
 */
export async function forkWatchLogin<T>(
	api: ForkApi,
	connection: ForkConnection,
	operation: () => Promise<T>,
): Promise<T> {
	if (connection.mode === "system") return operation();
	const expired = connection.state === "expired";
	try {
		const result = await operation();
		if (expired) void recheck(api, connection);
		return result;
	} catch (error) {
		if (!expired && error instanceof TRPCError && error.code === "UNAUTHORIZED")
			await recheck(api, connection);
		throw error;
	}
}

/** The accounts that the user must connect again. */
export function forkRefusedLogins(
	store: ForkConnectionStore,
): ForkServiceAvailability[] {
	return store
		.list()
		.filter((c) => c.enabled && c.mode !== "system" && c.state === "expired")
		.map((c) => ({
			connectionId: c.id,
			provider: c.provider,
			since: c.verifiedAt ?? 0,
			retryAt: 0,
			refused: true,
		}));
}
