import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { accessRequests, browserToken } from "./access.mjs";
import { deviceStore } from "./devices.mjs";
import { createGateway, requestOrigin } from "./gateway.mjs";
import { desktopOrigin, proxySocket } from "./proxy.mjs";
import { agentVersions, releaseTag } from "./versions.mjs";

process.umask(0o077);
const state = join(homedir(), ".paradev-private");
const devices = deviceStore(state);
const [command, arg] = process.argv.slice(2);
if (command === "pair") console.log(devices.pair());
else if (command === "devices") console.log(devices.list().join("\n"));
else if (command === "revoke") devices.revoke(arg);
else if (command === "serve") {
	const origin = new URL(arg);
	if (
		!origin.hostname.endsWith(".ts.net") ||
		origin.protocol !== "https:" ||
		arg !== origin.origin
	)
		throw Error("Expected an HTTPS origin");
	const configured = process.env.PRIVATE_WEB_ORIGIN;
	const webOrigin = configured ? new URL(configured) : undefined;
	if (
		webOrigin &&
		(webOrigin.protocol !== "https:" ||
			configured !== webOrigin.origin ||
			webOrigin.hostname.includes("*"))
	)
		throw Error("Expected an exact HTTPS web origin");
	await serve(origin, webOrigin);
} else {
	console.error(
		"Usage: paradev-private-host pair | devices | revoke DEVICE | serve https://HOST",
	);
	process.exitCode = 2;
}

async function serve(origin, webOrigin) {
	const prefix = fileURLToPath(new URL("../../", import.meta.url));
	const identityPath = join(state, "identity");

	try {
		writeFileSync(identityPath, randomUUID(), { flag: "wx" });
	} catch (e) {
		if (e.code !== "EEXIST") throw e;
	}
	const organizationId = readFileSync(identityPath, "utf8");
	const secret = randomBytes(32).toString("hex");
	const backend = "http://127.0.0.1:48271";
	const access = accessRequests(devices);
	const release = releaseTag(prefix);
	const agents = agentVersions();
	agents();
	const server = createServer(
		createGateway({
			origin,
			webOrigin,
			devices,
			access,
			organizationId,
			secret,
			backend,
			versions: () => ({ release, agents: agents() }),
		}),
	);
	server.on("upgrade", (req, socket, head) => {
		const site = requestOrigin(req.headers.host, origin, webOrigin);
		if (!site || !req.url.startsWith("/") || req.url.startsWith("//"))
			return socket.destroy();
		let path;
		try {
			path = new URL(req.url, site);
		} catch {
			return socket.destroy();
		}
		const browser = /^\/stream\/([a-zA-Z0-9_-]+)$/.exec(path.pathname);
		if (browser) {
			const valid = () => devices.valid(browserToken(req), "browser");
			if (req.headers.origin !== site.origin || !valid())
				return socket.destroy();
			const params = new URLSearchParams({ deltas: "text" });
			const since = path.searchParams.get("since");
			if (since) params.set("since", since);
			return proxySocket(
				req,
				socket,
				head,
				`/chat-v3/sessions/${browser[1]}/stream?${params}`,
				secret,
				valid,
			);
		}
		const token = path.searchParams.get("token");
		const valid = () => devices.valid(token, "desktop");
		if (
			site !== origin ||
			!desktopOrigin(req.headers.origin) ||
			!devices.touch(token, "desktop")
		)
			return socket.destroy();
		path.searchParams.delete("token");
		proxySocket(req, socket, head, path.pathname + path.search, secret, valid);
	});
	const child = spawn(
		join(prefix, "lib/node"),
		[join(prefix, "lib/host-service.js"), "--private-host"],
		{
			stdio: ["inherit", "inherit", "inherit", "ipc"],
			env: {
				...process.env,
				PATH: `${join(prefix, "bin")}:${process.env.PATH}`,
				PARADEV_HOME_DIR: state,
				SUPERSET_HOME_DIR: state,
				ORGANIZATION_ID: organizationId,
				HOST_CLIENT_ID: organizationId,
				HOST_DB_PATH: join(state, "host.db"),
				HOST_MIGRATIONS_FOLDER: join(prefix, "share/migrations"),
				HOST_SERVICE_SECRET: secret,
				PORT: "48271",
				HOST_SERVICE_PORT: "48271",
				SUPERSET_HOST_RUN_MODE: "local",
				AUTH_TOKEN: "offline",
				SUPERSET_AUTH_CONFIG_PATH: "",
				RELAY_URL: "",
				SUPERSET_API_URL: "http://127.0.0.1:1",
				SUPERSET_HOST_AUTO_UPDATE: "false",
				SUPERSET_HOST_INSTALL_SOURCE: "",
				CORS_ORIGINS: "null",
			},
		},
	);
	child.once("exit", (code) => {
		server.closeAllConnections();
		server.close();
		process.exitCode = code ?? 1;
	});
	server.once("error", (error) => {
		console.error(error.message);
		child.kill();
	});
	for (const signal of ["SIGTERM", "SIGINT"])
		process.once(signal, () => {
			server.close();
			child.kill(signal);
		});
	child.once("message", (message) => {
		if (message === "private-host-ready") server.listen(48270, "127.0.0.1");
	});
}
