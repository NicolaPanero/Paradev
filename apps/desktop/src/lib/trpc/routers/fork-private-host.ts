import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app, safeStorage, shell } from "electron";
import { latestForkReleaseTag } from "main/lib/fork-updates";
import { z } from "zod";
import { publicProcedure, router } from "..";
import {
	openLoginBrowser,
	reconnectCodex,
	reconnectInput,
	stopCodexReconnect,
} from "./fork-codex-reconnect";
import {
	browserAccessDecision,
	decideBrowserAccess,
	listBrowserAccess,
} from "./fork-private-host-browser-access";
import { pairingCodeOverSsh, sshTarget } from "./fork-private-host-ssh-code";
import { privateHostVersions } from "./fork-private-host-versions";

const endpoint = z
	.string()
	.url()
	.refine((value) => {
		const url = new URL(value);
		return (
			value === url.origin &&
			url.protocol === "https:" &&
			url.hostname.endsWith(".ts.net")
		);
	});
const credentials = z.object({
	protocol: z.literal(1),
	organizationId: z.string().uuid(),
	token: z.string().regex(/^[\w-]{43}$/),
});
const saved = credentials.extend({ url: endpoint });
function configPath() {
	return join(app.getPath("userData"), "private-host.enc");
}
function configured() {
	try {
		return saved.parse(
			JSON.parse(safeStorage.decryptString(readFileSync(configPath()))),
		);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
}
export const forkPrivateHostRouter = router({
	reconnectCodex: publicProcedure
		.input(reconnectInput)
		.mutation(({ input }) =>
			reconnectCodex(input, configured()?.url, (url) =>
				openLoginBrowser(url, (link) => shell.openExternal(link)),
			),
		),
	cancelCodex: publicProcedure
		.input(z.object({ id: z.string().uuid() }))
		.mutation(({ input }) => stopCodexReconnect(input.id)),
	status: publicProcedure.query(async () => {
		const host = configured();
		if (!host) return null;
		try {
			const response = await fetch(`${host.url}/private-host`, {
				headers: { Authorization: `Bearer ${host.token}` },
				redirect: "error",
				signal: AbortSignal.timeout(3500),
			});
			const info = await response.json();
			return {
				...host,
				online:
					response.ok &&
					info.protocol === 1 &&
					info.organizationId === host.organizationId,
				browserApproval:
					Array.isArray(info.capabilities) &&
					info.capabilities.includes("browser-approval"),
				...privateHostVersions(info),
			};
		} catch {
			return {
				...host,
				online: false,
				browserApproval: false,
				...privateHostVersions(null),
			};
		}
	}),
	latestRelease: publicProcedure.query(() => latestForkReleaseTag()),
	browserAccess: publicProcedure.query(async () => {
		const host = configured();
		return host ? listBrowserAccess(host) : null;
	}),
	decideBrowserAccess: publicProcedure
		.input(browserAccessDecision)
		.mutation(async ({ input }) => {
			const host = configured();
			if (!host) throw Error("Private host is not connected");
			await decideBrowserAccess(host, input);
		}),
	pairingCodeOverSsh: publicProcedure
		.input(z.object({ target: sshTarget }))
		.mutation(({ input }) => pairingCodeOverSsh(input.target)),
	configure: publicProcedure
		.input(
			z
				.object({ url: endpoint, code: z.string().regex(/^[\w-]{43}$/) })
				.nullable(),
		)
		.mutation(async ({ input }) => {
			stopCodexReconnect();
			if (!input) {
				rmSync(configPath(), { force: true });
				return;
			}
			if (!safeStorage.isEncryptionAvailable())
				throw Error("Keychain unavailable");
			const response = await fetch(`${input.url}/pair-desktop`, {
				method: "POST",
				redirect: "error",
				signal: AbortSignal.timeout(10000),
				headers: { "Content-Type": "application/json", Origin: input.url },
				body: JSON.stringify({ code: input.code }),
			});
			if (!response.ok)
				throw Error(`Device pairing failed (${response.status})`);
			const connection = {
				...credentials.parse(await response.json()),
				url: input.url,
			};
			const path = configPath();
			writeFileSync(
				`${path}.new`,
				safeStorage.encryptString(JSON.stringify(connection)),
				{ mode: 0o600 },
			);
			renameSync(`${path}.new`, path);
		}),
});
