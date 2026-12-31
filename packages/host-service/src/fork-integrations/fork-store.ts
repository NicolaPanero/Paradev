import { randomUUID } from "node:crypto";
import { encrypt } from "@superset/shared/auth-token-crypto";
import type {
	ForkConnection,
	ForkProviderId,
} from "@superset/shared/fork-integrations";
import { and, eq } from "drizzle-orm";
import type { HostDb } from "../db";
import { forkIntegrationConnections } from "../db/fork-schema";
import { forgetForkSecret, openForkSecret } from "./fork-secret-cache";

export interface ForkSecret {
	token?: string;
	email?: string;
	cloudId?: string;
	brokerSession?: string;
	refreshToken?: string;
}
export class ForkConnectionStore {
	constructor(
		readonly db: HostDb,
		readonly scope: string,
	) {}
	list(): ForkConnection[] {
		return this.db
			.select()
			.from(forkIntegrationConnections)
			.where(eq(forkIntegrationConnections.scope, this.scope))
			.all()
			.map((r) => r.metadata);
	}
	private row(id: string) {
		return this.db
			.select()
			.from(forkIntegrationConnections)
			.where(
				and(
					eq(forkIntegrationConnections.scope, this.scope),
					eq(forkIntegrationConnections.id, id),
				),
			)
			.get();
	}
	get(id: string): { connection: ForkConnection; secret: ForkSecret } | null {
		const row = this.row(id);
		if (!row) return null;
		return {
			connection: row.metadata,
			secret: row.secret
				? (JSON.parse(openForkSecret(row.secret)) as ForkSecret)
				: {},
		};
	}
	save(connection: ForkConnection, secret?: ForkSecret): ForkConnection {
		const previous = this.row(connection.id);
		connection = {
			...connection,
			revision: (previous?.metadata.revision ?? 0) + 1,
		};
		const sealed =
			secret === undefined
				? undefined
				: encrypt(JSON.stringify(secret)).toString("base64");
		this.db
			.insert(forkIntegrationConnections)
			.values({
				id: connection.id,
				scope: this.scope,
				provider: connection.provider,
				metadata: connection,
				secret: sealed ?? (previous ? undefined : null),
			})
			.onConflictDoUpdate({
				target: [
					forkIntegrationConnections.scope,
					forkIntegrationConnections.id,
				],
				set: {
					metadata: connection,
					...(sealed === undefined ? {} : { secret: sealed }),
				},
			})
			.run();
		if (sealed !== undefined) forgetForkSecret(previous?.secret ?? null);
		return connection;
	}
	create(
		provider: ForkProviderId,
		mode: ForkConnection["mode"],
		site: string | null,
	): ForkConnection {
		if (
			this.list().filter((c) => c.provider === provider && c.mode !== "system")
				.length >= 16
		)
			throw new Error("Connection limit reached");
		return {
			id: randomUUID(),
			provider,
			mode,
			label: provider,
			site,
			identity: null,
			enabled: true,
			state: "configured",
			source: mode,
			error: null,
			verifiedAt: null,
			expiresAt: null,
			brokerUrl: null,
		};
	}
	/** A second account keeps the one already in use as the default. */
	keepDefaultBefore(provider: ForkProviderId): void {
		const rows = this.list().filter((c) => c.provider === provider);
		if (rows.some((c) => c.isDefault)) return;
		const inUse = rows.filter((c) => c.enabled && c.mode !== "system");
		const [only] = inUse;
		if (inUse.length === 1 && only) this.save({ ...only, isDefault: true });
	}
	disconnect(id: string): ForkConnection | null {
		const row = this.get(id);
		if (!row) return null;
		const connection: ForkConnection = {
			...row.connection,
			enabled: false,
			agentAccess: false,
			state: "disconnected",
			error: null,
		};
		return this.save(connection, {});
	}
}
