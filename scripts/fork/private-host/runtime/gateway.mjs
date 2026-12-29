import { readFileSync } from "node:fs";

import { browserToken, describeBrowser, sessionCookie } from "./access.mjs";
import {
	attachmentImage,
	attachmentImageRoute,
	chatImage,
	imageRoute,
} from "./chat-image.mjs";
import { desktopHeaders, desktopOrigin, proxyHttp } from "./proxy.mjs";

const JSON_TYPE = "application/json";
const PENDING_ID =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BROWSER_ID = /^[a-f0-9]{64}\.browser$/;
const BROWSER_ACCESS =
	/^\/browser-access(?:\/(approve|deny|revoke)\/([^/]+))?$/;
const OPEN_PATHS = new Set(["/request-access", "/check-access", "/logout"]);
const SMALL_BODY = 4096;

const routes = new Map(
	Object.entries({
		workspaces: ["workspace.list"],
		importRepo: ["project.create", true],
		openWorkspace: ["workspaces.create", true],
		agents: ["settings.agentConfigs.list"],
		accounts: ["agents.accountOptions"],
		sessionAccounts: ["terminalAgents.listByWorkspace"],
		models: ["agents.modelCatalog"],
		chats: ["listSessions", false, true],
		chat: ["getSession", false, true],
		start: ["createSession", true, true],
		send: ["prompt", true, true],
		stop: ["cancelTurn", true, true],
		mode: ["setMode", true, true],
		config: ["setConfigOption", true, true],
		removeQueued: ["removeQueuedPrompt", true, true],
		steerQueued: ["steerQueuedPrompt", true, true],
		resumeQueue: ["resumeQueue", true, true],
		limitAccounts: ["usage.chatAccounts"],
		switchAccount: ["usage.switchChatAccount", true],
		respondToLimit: ["respondToUsageLimit", true, true],
		recover: ["recoverTurn", true, true],
		branches: ["git.listBranches"],
		files: ["filesystem.searchFiles"],
		history: ["getItems", false, true],
		respond: ["respondToApproval", true, true],
		changes: ["getTurnChanges", false, true],
		transfer: ["sessionTransfer.prepareFromChat", true],
		lineage: ["sessionTransfer.lineage"],
		upload: ["attachments.upload", true],
		beginUpload: ["forkAttachments.beginUpload", true],
		appendUpload: ["forkAttachments.appendUpload", true],
		finishUpload: ["forkAttachments.finishUpload", true],
		diff: ["git.getDiffPatch"],
		gitStatus: ["git.getStatus"],
		discover: ["discoverSessions", false, true],
		projects: ["project.list"],
		projectFolders: ["projectFolders.list"],
		workspaceFolders: ["projectFolders.listForWorkspace"],
		addFolder: ["projectFolders.add", true],
		removeFolder: ["projectFolders.remove", true],
		folderWorktrees: ["projectFolders.setIsolate", true],
		isolateFolder: ["projectFolders.isolate", true],
		browse: ["filesystem.browseHost"],
		repos: ["project.listGitHubRepositories"],
		createProject: ["project.create", true],
		createGroup: ["project.createGroup", true],
		newSession: ["workspaces.createSession", true],
		inspectWorkspace: ["workspaceCleanup.inspect"],
		deleteWorkspace: ["workspaceCleanup.destroy", true],
		inspectProject: ["forkHostManage.inspectProject"],
		deleteProject: ["forkHostManage.destroyProject", true],
		deleteChat: ["forkHostManage.deleteChat", true],
		ensureFolder: ["forkHostManage.ensureFolder", true],
	}),
);
const web = {
	"/": "index.html",
	"/navigation.js": "navigation.js",
	"/interaction.js": "interaction.js",
	"/client.js": "client.js",
	"/mobile.js": "mobile.js",
	"/icon-512.png": "icon-512.png",
	"/icon-192.png": "icon-192.png",
	"/manifest.webmanifest": "manifest.webmanifest",
	"/message.js": "message.js",
	"/recovery.js": "recovery.js",
	"/style.css": "style.css",
};

function manageBrowsers(devices, access, method, [, action, target]) {
	if (!action)
		return method === "GET"
			? [200, { pending: access.pending(), browsers: devices.browsers() }]
			: [405];
	if (method !== "POST") return [405];
	if (action === "revoke") {
		if (!BROWSER_ID.test(target)) return [400];
		try {
			devices.revoke(target);
		} catch (error) {
			if (error.code === "ENOENT") return [404];
			throw error;
		}
		return [200, {}];
	}
	if (!PENDING_ID.test(target)) return [400];
	return access.decide(target, action === "approve") ? [200, {}] : [404];
}

export function requestOrigin(host, origin, webOrigin) {
	if (host === origin.host) return origin;
	if (webOrigin && host === webOrigin.host) return webOrigin;
}

export function createGateway({
	origin,
	webOrigin,
	devices,
	access,
	organizationId,
	secret,
	backend,
	versions = () => ({}),
}) {
	return async (req, res) => {
		const reply = (
			status,
			body,
			type = "text/plain; charset=utf-8",
			extra = {},
		) => {
			res.writeHead(status, {
				"Content-Type": type,
				"Cache-Control": "no-store",
				"X-Content-Type-Options": "nosniff",
				"Content-Security-Policy":
					"default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
				...extra,
			});
			res.end(body);
		};
		try {
			const site = requestOrigin(req.headers.host, origin, webOrigin);
			if (!site) return reply(403, "Unexpected host");
			const desktopHost = site === origin;
			if (!req.url.startsWith("/") || req.url.startsWith("//"))
				return reply(400, "Invalid path");
			if (
				desktopHost &&
				req.method === "OPTIONS" &&
				desktopOrigin(req.headers.origin)
			) {
				res.writeHead(204, desktopHeaders(req.headers.origin));
				return res.end();
			}
			if (req.headers.authorization) {
				if (
					!desktopHost ||
					!desktopOrigin(req.headers.origin) ||
					!req.headers.authorization.startsWith("Bearer ") ||
					!devices.touch(req.headers.authorization.slice(7), "desktop")
				)
					return reply(403, "Forbidden");
				if (req.url === "/private-host")
					return reply(
						200,
						JSON.stringify({
							protocol: 1,
							organizationId,
							...versions(),
							capabilities: [
								"workspaces",
								"chat",
								"terminal",
								"transfer",
								"browser-approval",
							],
						}),
						JSON_TYPE,
					);
				const manage = BROWSER_ACCESS.exec(req.url);
				if (manage) {
					req.resume();
					const [status, body] = manageBrowsers(
						devices,
						access,
						req.method,
						manage,
					);
					return reply(
						status,
						body ? JSON.stringify(body) : "",
						body ? JSON_TYPE : undefined,
						desktopHeaders(req.headers.origin),
					);
				}
				return proxyHttp(req, res, secret);
			}
			const image = req.method === "GET" && imageRoute.exec(req.url);
			const attachment =
				req.method === "GET" && attachmentImageRoute.exec(req.url);
			if (image || attachment) {
				if (!devices.valid(browserToken(req), "browser"))
					return reply(401, "Pair this device");
				const file = attachment
					? await attachmentImage(attachment[1], backend, secret)
					: await chatImage(image, backend, secret);
				if (!file) return reply(404, "Image unavailable");
				return reply(200, file.bytes, file.type, {
					"Cross-Origin-Resource-Policy": "same-origin",
					"Content-Security-Policy":
						"sandbox; default-src 'none'; frame-ancestors 'none'",
				});
			}
			if (req.method === "GET" && Object.hasOwn(web, req.url)) {
				const name = web[req.url];
				return reply(
					200,
					readFileSync(new URL(name, import.meta.url)),
					{
						"index.html": "text/html; charset=utf-8",
						"navigation.js": "text/javascript",
						"interaction.js": "text/javascript",
						"client.js": "text/javascript",
						"mobile.js": "text/javascript",
						"icon-512.png": "image/png",
						"icon-192.png": "image/png",
						"manifest.webmanifest": "application/manifest+json",
						"message.js": "text/javascript",
						"recovery.js": "text/javascript",
						"style.css": "text/css",
					}[name],
				);
			}
			if (
				req.method !== "POST" ||
				req.headers.origin !== site.origin ||
				req.headers["content-type"] !== JSON_TYPE
			)
				return reply(403, "Forbidden");
			const pairing = req.url === "/pair" || req.url === "/pair-desktop";
			if (!desktopHost && req.url === "/pair-desktop")
				return reply(403, "Forbidden");
			const open = OPEN_PATHS.has(req.url);
			const token = browserToken(req);
			if (!pairing && !open) {
				if (!devices.touch(token)) return reply(401, "Pair this device");
				res.setHeader("Set-Cookie", sessionCookie(token));
			}
			const limit =
				req.url === "/upload" || req.url === "/appendUpload"
					? 12 * 1024 * 1024
					: open
						? SMALL_BODY
						: 1024 * 1024;
			const chunks = [];
			let bytes = 0;
			for await (const chunk of req) {
				bytes += chunk.length;
				if (bytes > limit) return reply(413, "Request too large");
				chunks.push(chunk);
			}
			const data = JSON.parse(Buffer.concat(chunks).toString() || "{}");
			if (req.url === "/request-access") {
				const request = access.create(
					describeBrowser(req.headers["user-agent"]),
				);
				if (!request) return reply(429, "Too many pending requests");
				return reply(200, JSON.stringify(request), JSON_TYPE);
			}
			if (req.url === "/check-access") {
				const { status, token: issued } = access.check(data?.ticket);
				if (issued) res.setHeader("Set-Cookie", sessionCookie(issued));
				return reply(200, JSON.stringify({ status }), JSON_TYPE);
			}
			if (req.url === "/logout") {
				devices.forget(token);
				res.setHeader("Set-Cookie", sessionCookie("", 0));
				return reply(200, "{}", JSON_TYPE);
			}
			if (pairing) {
				const desktop = req.url === "/pair-desktop";
				const issued = devices.exchange(
					data?.code,
					desktop ? "desktop" : "browser",
					describeBrowser(req.headers["user-agent"]),
				);
				if (!issued) return reply(403, "Invalid or expired code");
				if (desktop)
					return reply(
						200,
						JSON.stringify({ protocol: 1, organizationId, token: issued }),
						JSON_TYPE,
					);
				res.setHeader("Set-Cookie", sessionCookie(issued));
				return reply(200, "{}", JSON_TYPE);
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
					"content-type": JSON_TYPE,
				},
				body: mutation ? json : undefined,
				redirect: "error",
			});
			if (req.url === "/sessionAccounts" && result.ok) {
				const body = await result.json();
				body.result.data.json = body.result.data.json
					.filter((binding) => binding.account)
					.map(({ terminalId, account }) => ({
						terminalId,
						selection: account.selection,
					}));
				return reply(200, JSON.stringify(body), JSON_TYPE);
			}
			if (req.url === "/agents" && result.ok) {
				const body = await result.json();
				body.result.data.json = body.result.data.json.map(
					({ id, presetId, label }) => ({ id, presetId, label }),
				);
				return reply(200, JSON.stringify(body), JSON_TYPE);
			}
			return reply(result.status, await result.text(), JSON_TYPE);
		} catch (e) {
			return reply(e instanceof SyntaxError ? 400 : 502, "Request failed");
		}
	};
}
