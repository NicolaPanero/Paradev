import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app, safeStorage } from "electron";
import { z } from "zod";
import { publicProcedure, router } from "..";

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
			};
		} catch {
			return { ...host, online: false };
		}
	}),
	configure: publicProcedure
		.input(
			z
				.object({ url: endpoint, code: z.string().regex(/^[\w-]{43}$/) })
				.nullable(),
		)
		.mutation(async ({ input }) => {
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
