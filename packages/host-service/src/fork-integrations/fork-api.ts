import type {
	ForkConnection,
	ForkIdentity,
} from "@superset/shared/fork-integrations";
import {
	FORK_PROVIDER_DEFINITIONS,
	isForkServiceUnavailable,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import type { GitCredentialProvider } from "../runtime/git";
import { forkAvailability } from "./fork-availability";
import { forkCooldown } from "./fork-cooldown";
import { forkFetch } from "./fork-http";
import { forkWatchLogin } from "./fork-login-check";
import { forkAccessSecret } from "./fork-oauth";
import {
	forkSentryIdentity,
	forkSentryOrganizationPath,
} from "./fork-sentry-account";
import type { ForkConnectionStore } from "./fork-store";

export const SYSTEM_GITHUB = "system:github";
/** A light request that says if the service of an account answers again. */
export function forkProbePath(connection: ForkConnection): string {
	if (connection.provider === "jira") return "/rest/api/3/myself";
	if (connection.provider === "sentry")
		return `${forkSentryOrganizationPath(connection)}/?detailed=0`;
	return "/user";
}
class ForkNoLoginError extends TRPCError {
	constructor() {
		super({
			code: "PRECONDITION_FAILED",
			message: "Connect an account in Fork Settings",
		});
	}
}
/** Jira token connections that answered only through the cloud gateway. */
const jiraGatewayTokens = new Set<string>();
export class ForkApi {
	constructor(
		readonly store: ForkConnectionStore,
		readonly credentials: GitCredentialProvider,
		readonly transport: typeof forkFetch = forkFetch,
	) {}
	connection(id: string): ForkConnection {
		const connection = this.store.get(id)?.connection;
		if (connection) {
			if (!connection.enabled)
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message: "This connection is disabled",
				});
			return connection;
		}
		if (id !== SYSTEM_GITHUB)
			throw new TRPCError({
				code: "NOT_FOUND",
				message: "Connection not found",
			});
		return {
			id,
			provider: "github",
			mode: "system",
			site: "https://github.com",
			label: "GitHub",
			enabled: true,
			state: "configured",
			identity: null,
			source: "system",
			error: null,
			expiresAt: null,
			verifiedAt: null,
			brokerUrl: null,
		};
	}
	async auth(id: string): Promise<{
		base: string;
		headers: Record<string, string>;
		fallbackBase?: string;
	}> {
		const c = this.connection(id);
		const secret =
			c.mode === "system"
				? {
						token: (await this.credentials.getToken("github.com")) ?? undefined,
					}
				: await forkAccessSecret(this.store, id);
		if (!secret.token) throw new ForkNoLoginError();
		const authorization =
			c.mode === "token" && ["bitbucket", "jira"].includes(c.provider)
				? `Basic ${Buffer.from(`${secret.email ?? ""}:${secret.token}`).toString("base64")}`
				: `Bearer ${secret.token}`;
		const headers = {
			authorization,
			accept: "application/json",
			"content-type": "application/json",
		};
		const definition = FORK_PROVIDER_DEFINITIONS[c.provider];
		if (definition.apiBase) return { base: definition.apiBase, headers };
		if (c.provider === "sentry") return { base: `${c.site}/api/0`, headers };
		const cloudId = "cloudId" in secret ? secret.cloudId : undefined;
		const gateway = cloudId
			? `https://api.atlassian.com/ex/jira/${encodeURIComponent(cloudId)}`
			: undefined;
		const site =
			c.site && /^https:\/\/[^/]+\.atlassian\.net\/?$/.test(c.site)
				? c.site.replace(/\/$/, "")
				: undefined;
		if (gateway && (c.mode !== "token" || !site))
			return { base: gateway, headers };
		if (!site)
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: "Configure a Jira Cloud site",
			});
		// Classic API tokens work only on the site; scoped ones only on the gateway.
		if (gateway && jiraGatewayTokens.has(`${this.store.scope}:${id}`))
			return { base: gateway, headers };
		return { base: site, headers, fallbackBase: gateway };
	}
	async request<T>(
		id: string,
		path: string,
		method = "GET",
		body?: unknown,
		onHeaders?: (headers: Headers) => void,
	): Promise<T> {
		if (!path.startsWith("/") || path.startsWith("//"))
			throw new Error("Invalid API path");
		const connection = this.connection(id);
		const operation = async () => {
			const { base, headers, fallbackBase } = await this.auth(id);
			const send = (root: string) =>
				this.transport<T>(`${root}${path}`, {
					method,
					headers,
					...(body === undefined ? {} : { body: JSON.stringify(body) }),
					...(onHeaders ? { onHeaders } : {}),
				});
			if (!fallbackBase) return send(base);
			try {
				return await send(base);
			} catch (error) {
				if (!(error instanceof TRPCError && error.code === "UNAUTHORIZED"))
					throw error;
				const result = await send(fallbackBase);
				jiraGatewayTokens.add(`${this.store.scope}:${id}`);
				return result;
			}
		};
		const run = () =>
			forkCooldown(this.store).run(id, method, () =>
				forkAvailability(this.store).run(connection, operation),
			);
		return path === forkProbePath(connection)
			? run()
			: forkWatchLogin(this, connection, run);
	}
	async verify(id: string): Promise<ForkConnection> {
		const c = this.connection(id);
		try {
			if (
				c.mode === "system" &&
				"invalidateToken" in this.credentials &&
				typeof this.credentials.invalidateToken === "function"
			)
				this.credentials.invalidateToken("github.com");
			let identity: ForkIdentity;
			if (c.provider === "github") {
				const u = await this.request<{
					id: number;
					login: string;
					name: string | null;
					avatar_url: string;
				}>(id, "/user");
				identity = {
					id: String(u.id),
					login: u.login,
					name: u.name,
					avatarUrl: u.avatar_url,
				};
			} else if (c.provider === "bitbucket") {
				const u = await this.request<{
					uuid: string;
					username?: string;
					nickname: string;
					display_name: string;
					links: { avatar?: { href: string } };
				}>(id, "/user");
				identity = {
					id: u.uuid,
					login: u.username ?? u.nickname,
					name: u.display_name,
					avatarUrl: u.links.avatar?.href ?? null,
				};
			} else if (c.provider === "sentry") {
				identity = await forkSentryIdentity(c, (path) =>
					this.request(id, path),
				);
			} else {
				const u = await this.request<{
					accountId: string;
					displayName: string;
					emailAddress?: string;
					avatarUrls?: Record<string, string>;
				}>(id, "/rest/api/3/myself");
				identity = {
					id: u.accountId,
					login: u.emailAddress ?? u.displayName,
					name: u.displayName,
					avatarUrl: u.avatarUrls?.["48x48"] ?? null,
				};
			}
			const source =
				c.mode === "system" &&
				"tokenSource" in this.credentials &&
				typeof this.credentials.tokenSource === "function"
					? (this.credentials.tokenSource("github.com") as string | null)
					: c.source;
			const next: ForkConnection = {
				...c,
				source,
				identity,
				state: "connected",
				error: null,
				verifiedAt: Date.now(),
			};
			const current = this.store.get(id)?.connection;
			if (current?.revision !== c.revision) return current ?? next;
			return this.store.save(next);
		} catch (error) {
			const message =
				error instanceof Error ? error.message : "Connection failed";
			if (isForkServiceUnavailable(error)) return { ...c, error: message };
			const signedOut =
				c.mode === "system" && error instanceof ForkNoLoginError;
			const next: ForkConnection = {
				...c,
				state: signedOut
					? "disconnected"
					: error instanceof TRPCError && error.code === "UNAUTHORIZED"
						? "expired"
						: "error",
				error: signedOut ? null : message,
				verifiedAt: Date.now(),
			};
			const current = this.store.get(id)?.connection;
			if (current?.revision !== c.revision) return current ?? next;
			return this.store.save(next);
		}
	}
}
