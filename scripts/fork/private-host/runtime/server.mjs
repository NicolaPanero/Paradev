import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { deviceStore } from "./devices.mjs";
import {
	desktopHeaders,
	desktopOrigin,
	proxyHttp,
	proxySocket,
} from "./proxy.mjs";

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
	await serve(origin);
} else {
	console.error(
		"Usage: paradev-private-host pair | devices | revoke DEVICE | serve https://HOST",
	);
	process.exitCode = 2;
}

async function serve(origin) {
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
	const routes = new Map(
		Object.entries({
			workspaces: ["workspace.list"],
			importRepo: ["project.create", true],
			openWorkspace: ["workspaces.create", true],
			agents: ["settings.agentConfigs.list"],
			chats: ["listSessions", false, true],
			start: ["createSession", true, true],
			send: ["prompt", true, true],
			history: ["getItems", false, true],
			respond: ["respondToApproval", true, true],
			changes: ["getTurnChanges", false, true],
			transfer: ["sessionTransfer.prepareFromChat", true],
			lineage: ["sessionTransfer.lineage"],
			upload: ["attachments.upload", true],
			diff: ["git.getDiffPatch"],
			discover: ["discoverSessions", false, true],
		}),
	);
	const browserToken = (req) =>
		req.headers.cookie?.match(
			/(?:^|; *)__Host-paradev=([\w-]{43})(?:;|$)/,
		)?.[1];
	const web = {
		"/": "index.html",
		"/client.js": "client.js",
		"/style.css": "style.css",
	};
	const server = createServer(async (req, res) => {
		const reply = (status, body, type = "text/plain; charset=utf-8") => {
			res.writeHead(status, {
				"Content-Type": type,
				"Cache-Control": "no-store",
				"X-Content-Type-Options": "nosniff",
				"Content-Security-Policy":
					"default-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
			});
			res.end(body);
		};
		try {
			if (req.headers.host !== origin.host)
				return reply(403, "Unexpected host");
			if (!req.url.startsWith("/") || req.url.startsWith("//"))
				return reply(400, "Invalid path");
			if (req.method === "OPTIONS" && desktopOrigin(req.headers.origin)) {
				res.writeHead(204, desktopHeaders(req.headers.origin));
				return res.end();
			}
			if (req.headers.authorization) {
				if (
					!desktopOrigin(req.headers.origin) ||
					!devices.valid(req.headers.authorization.slice(7), "desktop") ||
					!req.headers.authorization.startsWith("Bearer ")
				)
					return reply(403, "Forbidden");
				if (req.url === "/private-host")
					return reply(
						200,
						JSON.stringify({
							protocol: 1,
							organizationId,
							capabilities: ["workspaces", "chat", "terminal", "transfer"],
						}),
						"application/json",
					);
				return proxyHttp(req, res, secret);
			}
			if (req.method === "GET" && Object.hasOwn(web, req.url)) {
				const name = web[req.url];
				return reply(
					200,
					readFileSync(new URL(name, import.meta.url)),
					{
						"index.html": "text/html; charset=utf-8",
						"client.js": "text/javascript",
						"style.css": "text/css",
					}[name],
				);
			}
			if (
				req.method !== "POST" ||
				req.headers.origin !== origin.origin ||
				req.headers["content-type"] !== "application/json"
			)
				return reply(403, "Forbidden");
			const pairing = req.url === "/pair" || req.url === "/pair-desktop";
			if (!pairing && !devices.valid(browserToken(req), "browser"))
				return reply(401, "Pair this device");
			const limit = req.url === "/upload" ? 12 * 1024 * 1024 : 1024 * 1024;
			const chunks = [];
			let bytes = 0;
			for await (const chunk of req) {
				bytes += chunk.length;
				if (bytes > limit) return reply(413, "Request too large");
				chunks.push(chunk);
			}
			const data = JSON.parse(Buffer.concat(chunks).toString() || "{}");
			if (pairing) {
				const desktop = req.url === "/pair-desktop";
				const token = devices.exchange(
					data?.code,
					desktop ? "desktop" : "browser",
				);
				if (!token) return reply(403, "Invalid or expired code");
				if (desktop)
					return reply(
						200,
						JSON.stringify({ protocol: 1, organizationId, token }),
						"application/json",
					);
				res.setHeader(
					"Set-Cookie",
					`__Host-paradev=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000`,
				);
				return reply(200, "{}", "application/json");
			}
			const route = routes.get(req.url?.slice(1));
			if (!route) return reply(404, "Unknown operation");
			const [procedure, mutation, chat] = route;
			const url = new URL(
				(chat ? "/chat-v3/trpc/" : "/trpc/") + procedure,
				backend,
			);
			const json = JSON.stringify(chat ? data : { json: data });
			if (!mutation) url.searchParams.set("input", json);
			const result = await fetch(url, {
				method: mutation ? "POST" : "GET",
				headers: {
					authorization: `Bearer ${secret}`,
					"content-type": "application/json",
				},
				body: mutation ? json : undefined,
				redirect: "error",
			});
			if (req.url === "/agents" && result.ok) {
				const body = await result.json();
				body.result.data.json = body.result.data.json.map(
					({ id, presetId, label }) => ({ id, presetId, label }),
				);
				return reply(200, JSON.stringify(body), "application/json");
			}
			return reply(result.status, await result.text(), "application/json");
		} catch (e) {
			return reply(e instanceof SyntaxError ? 400 : 502, "Request failed");
		}
	});
	server.on("upgrade", (req, socket, head) => {
		if (
			req.headers.host !== origin.host ||
			!req.url.startsWith("/") ||
			req.url.startsWith("//")
		)
			return socket.destroy();
		let path;
		try {
			path = new URL(req.url, origin);
		} catch {
			return socket.destroy();
		}
		const browser = /^\/stream\/([a-zA-Z0-9_-]+)$/.exec(path.pathname);
		if (browser) {
			const valid = () => devices.valid(browserToken(req), "browser");
			if (req.headers.origin !== origin.origin || !valid())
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
		if (!desktopOrigin(req.headers.origin) || !valid()) return socket.destroy();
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
