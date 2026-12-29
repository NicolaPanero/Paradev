import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	accessRequests,
	describeBrowser,
	MAX_REQUESTS,
	REQUEST_TTL,
} from "./runtime/access.mjs";
import { BROWSER_LIFETIME, deviceStore } from "./runtime/devices.mjs";
import { createGateway } from "./runtime/gateway.mjs";

const DAY = 86400000;
const origin = new URL("https://host.example.ts.net");
const hash = (token: string) =>
	createHash("sha256").update(token).digest("hex");

let time = 1_700_000_000_000;
let root: string;
const servers: Server[] = [];
const now = () => time;

beforeEach(() => {
	time = 1_700_000_000_000;
	root = mkdtempSync(join(tmpdir(), "fork-browser-access-"));
});
afterEach(() => {
	for (const server of servers.splice(0)) server.close();
	rmSync(root, { recursive: true });
});

function gateway(webOrigin?: URL, backend = "http://127.0.0.1:1") {
	const devices = deviceStore(root, { now });
	const access = accessRequests(devices, { now });
	const server = createServer(
		createGateway({
			origin,
			webOrigin,
			devices,
			access,
			organizationId: "org",
			secret: "secret",
			backend,
		}),
	);
	servers.push(server);
	server.listen(0, "127.0.0.1");
	const port = () => (server.address() as AddressInfo).port;
	function call(
		method: string,
		path: string,
		{
			body = "{}",
			headers = {},
		}: { body?: string; headers?: Record<string, string> } = {},
	) {
		return new Promise<{
			status: number;
			headers: Record<string, string | string[] | undefined>;
			text: string;
		}>((resolve, reject) => {
			const req = request(
				{
					hostname: "127.0.0.1",
					port: port(),
					path,
					method,
					headers: { host: origin.host, ...headers },
				},
				(res) => {
					let text = "";
					res.setEncoding("utf8");
					res.on("data", (chunk) => (text += chunk));
					res.on("end", () =>
						resolve({
							status: res.statusCode ?? 0,
							headers: res.headers,
							text,
						}),
					);
				},
			);
			req.on("error", reject);
			req.end(method === "GET" ? undefined : body);
		});
	}
	const browser = (
		path: string,
		data: unknown = {},
		extra: Record<string, string> = {},
	) =>
		call("POST", path, {
			body: JSON.stringify(data),
			headers: {
				origin: origin.origin,
				"content-type": "application/json",
				...extra,
			},
		});
	const desktopToken = devices.exchange(devices.pair(), "desktop");
	const desktop = (method: string, path: string) =>
		call(method, path, {
			headers: {
				authorization: `Bearer ${desktopToken}`,
				origin: "null",
				"content-type": "application/json",
			},
		});
	return { devices, access, browser, desktop, call };
}
const cookieOf = (response: { headers: Record<string, unknown> }) =>
	String((response.headers["set-cookie"] as string[])[0]).split(";")[0];
const tokenOf = (cookie: string) => cookie.split("=")[1];

async function approveRequest(g: ReturnType<typeof gateway>, ticket: string) {
	const [{ id }] = JSON.parse(
		(await g.desktop("GET", "/browser-access")).text,
	).pending;
	expect(
		(await g.desktop("POST", `/browser-access/approve/${id}`)).status,
	).toBe(200);
	const checked = await g.browser("/check-access", { ticket });
	expect(JSON.parse(checked.text)).toEqual({ status: "approved" });
	return cookieOf(checked);
}
async function approvedCookie(g: ReturnType<typeof gateway>) {
	const { ticket } = JSON.parse((await g.browser("/request-access")).text);
	return { cookie: await approveRequest(g, ticket), ticket };
}

test("the desktop approves a browser that proves its code, once", async () => {
	const g = gateway();
	const requested = await g.browser(
		"/request-access",
		{},
		{
			"user-agent":
				"Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
		},
	);
	const { ticket, code, expiresAt } = JSON.parse(requested.text);
	expect(code).toMatch(/^\d{4}$/);
	expect(ticket).toMatch(/^[-\w]{43}$/);
	expect(expiresAt).toBe(time + REQUEST_TTL);
	expect(
		JSON.parse((await g.browser("/check-access", { ticket })).text),
	).toEqual({ status: "pending" });

	const listed = await g.desktop("GET", "/browser-access");
	expect(JSON.parse(listed.text)).toEqual({
		pending: [
			{
				id: expect.stringMatching(/^[0-9a-f-]{36}$/),
				code,
				label: "Safari on iPhone",
				expiresAt,
			},
		],
		browsers: [],
	});
	expect(listed.text).not.toContain(ticket);

	const cookie = await approveRequest(g, ticket);
	const replay = await g.browser("/check-access", { ticket });
	expect(JSON.parse(replay.text)).toEqual({ status: "expired" });
	expect(replay.headers["set-cookie"]).toBeUndefined();

	const after = JSON.parse((await g.desktop("GET", "/browser-access")).text);
	expect(after.pending).toEqual([]);
	expect(after.browsers).toEqual([
		{
			id: `${hash(tokenOf(cookie))}.browser`,
			label: "Safari on iPhone",
			lastActive: time,
		},
	]);
	expect((await g.browser("/nothing", {}, { cookie })).status).toBe(404);
});

test("a denied request is reported once and issues no credential", async () => {
	const g = gateway();
	const { ticket } = JSON.parse((await g.browser("/request-access")).text);
	const [{ id }] = JSON.parse(
		(await g.desktop("GET", "/browser-access")).text,
	).pending;
	await g.desktop("POST", `/browser-access/deny/${id}`);
	const denied = await g.browser("/check-access", { ticket });
	expect(JSON.parse(denied.text)).toEqual({ status: "denied" });
	expect(denied.headers["set-cookie"]).toBeUndefined();
	expect(g.devices.browsers()).toEqual([]);
	expect(
		(await g.desktop("POST", `/browser-access/approve/${id}`)).status,
	).toBe(404);
});

test("a request expires after five minutes, approved or not", async () => {
	const g = gateway();
	const { ticket } = JSON.parse((await g.browser("/request-access")).text);
	const [{ id }] = g.access.pending();
	time += REQUEST_TTL - 1;
	expect(g.access.check(ticket)).toEqual({ status: "pending" });
	expect(
		await g.desktop("POST", `/browser-access/approve/${id}`),
	).toMatchObject({ status: 200 });
	time += 1;
	expect(g.access.check(ticket)).toEqual({ status: "expired" });
	expect(g.devices.browsers()).toEqual([]);
	expect(g.access.pending()).toEqual([]);
});

test("pending requests are capped and codes stay unique among live ones", async () => {
	const g = gateway();
	const codes = new Set<string>();
	for (let i = 0; i < MAX_REQUESTS; i++)
		codes.add(JSON.parse((await g.browser("/request-access")).text).code);
	expect(codes.size).toBe(MAX_REQUESTS);
	expect((await g.browser("/request-access")).status).toBe(429);
	time += REQUEST_TTL;
	expect((await g.browser("/request-access")).status).toBe(200);
});

test("only the desktop can manage browsers, and only from the app", async () => {
	const g = gateway();
	const { cookie } = await approvedCookie(g);
	await g.browser("/request-access");
	const [{ id }] = g.access.pending();
	const browserId = `${hash(tokenOf(cookie))}.browser`;

	for (const path of [
		"/browser-access",
		`/browser-access/approve/${id}`,
		`/browser-access/revoke/${browserId}`,
	])
		expect((await g.browser(path, {}, { cookie })).status).toBe(404);
	expect(g.access.pending()).toHaveLength(1);
	expect(g.devices.valid(tokenOf(cookie), "browser")).toBe(true);

	const asBearer = (token: string, originHeader: string) =>
		g.call("GET", "/browser-access", {
			headers: { authorization: `Bearer ${token}`, origin: originHeader },
		});
	expect((await asBearer(tokenOf(cookie), "null")).status).toBe(403);
	expect((await asBearer("x".repeat(43), "null")).status).toBe(403);
	const desktopToken = g.devices.exchange(g.devices.pair(), "desktop");
	expect((await asBearer(desktopToken, origin.origin)).status).toBe(403);
	const allowed = await asBearer(desktopToken, "http://localhost:5173");
	expect(allowed.status).toBe(200);
	expect(allowed.headers["access-control-allow-origin"]).toBe(
		"http://localhost:5173",
	);
	expect(
		(
			await g.call("POST", "/browser-access/approve/not-a-uuid", {
				headers: {
					authorization: `Bearer ${desktopToken}`,
					origin: "null",
				},
			})
		).status,
	).toBe(400);
	expect((await g.desktop("POST", "/browser-access")).status).toBe(405);

	const asCookie = await g.browser(
		"/request-access",
		{},
		{ cookie: `${cookie}` },
	);
	expect(asCookie.status).toBe(200);
	const stolen = await g.call("POST", "/workspaces", {
		headers: {
			origin: origin.origin,
			"content-type": "application/json",
			cookie: `__Host-paradev=${g.devices.exchange(g.devices.pair(), "desktop")}`,
		},
	});
	expect(stolen.status).toBe(401);
});

test("access requests need a same-origin JSON POST", async () => {
	const g = gateway();
	const json = { "content-type": "application/json" };
	for (const path of ["/request-access", "/check-access", "/logout"]) {
		expect((await g.call("POST", path, { headers: json })).status).toBe(403);
		expect(
			(
				await g.call("POST", path, {
					headers: { ...json, origin: "https://evil.example" },
				})
			).status,
		).toBe(403);
		expect(
			(
				await g.call("POST", path, {
					headers: { origin: origin.origin, "content-type": "text/plain" },
				})
			).status,
		).toBe(403);
		expect(
			(await g.call("GET", path, { headers: { origin: origin.origin } }))
				.status,
		).toBe(403);
	}
	expect(g.access.pending()).toEqual([]);
	expect((await g.browser("/check-access", { ticket: 5 })).text).toBe(
		'{"status":"expired"}',
	);
	expect((await g.browser("/request-access", "x".repeat(5000))).status).toBe(
		413,
	);
});

test("a browser stays signed in for 30 days after its last HTTP request", async () => {
	const g = gateway();
	const { cookie } = await approvedCookie(g);
	const token = tokenOf(cookie);
	const file = join(root, "devices", `${hash(token)}.browser`);
	const issued = time;
	for (let i = 0; i < 3; i++) {
		time += 20 * DAY;
		const response = await g.browser("/nothing", {}, { cookie });
		expect(response.status).toBe(404);
		expect(String(response.headers["set-cookie"])).toBe(
			`__Host-paradev=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000`,
		);
		expect(Number(readFileSync(file, "utf8"))).toBe(time + BROWSER_LIFETIME);
	}
	expect(time - issued).toBe(60 * DAY);
	expect(g.devices.browsers()[0].lastActive).toBe(time);
	time += 30 * DAY;
	const expired = await g.browser("/nothing", {}, { cookie });
	expect(expired.status).toBe(401);
	expect(expired.headers["set-cookie"]).toBeUndefined();
	expect(g.devices.browsers()).toEqual([]);
	expect(existsSync(file)).toBe(false);
});

test("a websocket validity check does not extend a browser session", () => {
	const { devices } = { devices: deviceStore(root, { now }) };
	const token = devices.issueBrowser("Chrome on Mac");
	const file = join(root, "devices", `${hash(token)}.browser`);
	const expiry = Number(readFileSync(file, "utf8"));
	time += 29 * DAY;
	expect(devices.valid(token, "browser")).toBe(true);
	expect(Number(readFileSync(file, "utf8"))).toBe(expiry);
	time += DAY;
	expect(devices.valid(token, "browser")).toBe(false);
});

test("legacy numeric files stay valid, and touch only extends live browsers", () => {
	const devices = deviceStore(root, { now });
	const legacy = "L".repeat(43);
	const file = join(root, "devices", `${hash(legacy)}.browser`);
	writeFileSync(file, String(time + 10 * DAY));
	expect(devices.valid(legacy, "browser")).toBe(true);
	expect(devices.browsers()).toEqual([
		{
			id: `${hash(legacy)}.browser`,
			label: "Browser",
			lastActive: time + 10 * DAY - BROWSER_LIFETIME,
		},
	]);
	expect(devices.touch(legacy)).toBe(true);
	expect(readFileSync(file, "utf8")).toBe(String(time + BROWSER_LIFETIME));

	time += BROWSER_LIFETIME;
	expect(devices.touch(legacy)).toBe(false);
	expect(readFileSync(file, "utf8")).toBe(String(time));
	expect(devices.touch("short")).toBe(false);
});

test("touch never recreates a browser that the CLI revoked", () => {
	const devices = deviceStore(root, { now });
	const token = devices.issueBrowser("Firefox on Linux");
	const id = `${hash(token)}.browser`;
	devices.revoke(id);
	expect(devices.touch(token)).toBe(false);
	expect(existsSync(join(root, "devices", id))).toBe(false);
	expect(existsSync(join(root, "devices", `${id}.label`))).toBe(false);
	expect(devices.valid(token, "browser")).toBe(false);
});

test("desktop credentials expire only after 30 days without use", async () => {
	const g = gateway();
	const device = g.devices.list().find((file) => file.endsWith(".desktop"));
	const file = join(root, "devices", String(device));
	time += 29 * DAY;
	expect((await g.desktop("GET", "/private-host")).status).toBe(200);
	expect(readFileSync(file, "utf8")).toBe(String(time + 30 * DAY));
	time += 29 * DAY;
	expect((await g.desktop("GET", "/private-host")).status).toBe(200);
	time += 30 * DAY;
	expect((await g.desktop("GET", "/private-host")).status).toBe(403);
	const other = g.devices.exchange(g.devices.pair(), "desktop");
	expect(g.devices.touch(other, "browser")).toBe(false);
	expect(g.devices.touch(other, "desktop")).toBe(true);
});

test("the desktop revokes a browser and its cookie stops working", async () => {
	const g = gateway();
	const { cookie } = await approvedCookie(g);
	const id = `${hash(tokenOf(cookie))}.browser`;
	expect((await g.desktop("POST", `/browser-access/revoke/${id}`)).status).toBe(
		200,
	);
	expect((await g.browser("/nothing", {}, { cookie })).status).toBe(401);
	expect((await g.desktop("POST", `/browser-access/revoke/${id}`)).status).toBe(
		404,
	);
	expect(
		(await g.desktop("POST", "/browser-access/revoke/..%2Fx")).status,
	).toBe(400);
	expect(existsSync(join(root, "devices", `${id}.label`))).toBe(false);
});

test("logout revokes the browser and clears its cookie", async () => {
	const g = gateway();
	const { cookie } = await approvedCookie(g);
	const response = await g.browser("/logout", {}, { cookie });
	expect(response.status).toBe(200);
	expect(String(response.headers["set-cookie"])).toContain("Max-Age=0");
	expect(g.devices.valid(tokenOf(cookie), "browser")).toBe(false);
	expect((await g.browser("/nothing", {}, { cookie })).status).toBe(401);
	expect((await g.browser("/logout")).status).toBe(200);
});

test("the capabilities include browser approval", async () => {
	const g = gateway();
	const response = await g.desktop("GET", "/private-host");
	expect(JSON.parse(response.text).capabilities).toContain("browser-approval");
});

test("browser labels come from a short fixed vocabulary", () => {
	expect(
		describeBrowser(
			"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
		),
	).toBe("Chrome on Mac");
	expect(
		describeBrowser(
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 Edg/120.0",
		),
	).toBe("Edge on Windows");
	expect(
		describeBrowser(
			"Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0",
		),
	).toBe("Firefox on Linux");
	expect(describeBrowser("<script>alert(1)</script>")).toBe("Browser");
	expect(describeBrowser(undefined)).toBe("Browser");
});

test("a browser paired by the CLI code keeps working with a label", async () => {
	const g = gateway();
	const code = g.devices.pair();
	const response = await g.browser(
		"/pair",
		{ code },
		{
			"user-agent":
				"Mozilla/5.0 (Android 14) Chrome/120.0 Mobile Safari/537.36",
		},
	);
	expect(response.status).toBe(200);
	expect(g.devices.browsers()[0].label).toBe("Chrome on Android");
});

test("a configured web host accepts only its own browser origin", async () => {
	const web = new URL("https://mobile.example.com");
	const g = gateway(web);
	const headers = { host: web.host, origin: web.origin };
	expect((await g.browser("/request-access", {}, headers)).status).toBe(200);
	expect(
		(await g.browser("/request-access", {}, { host: web.host })).status,
	).toBe(403);
	expect(
		(await g.browser("/request-access", {}, { origin: web.origin })).status,
	).toBe(403);
	expect((await g.browser("/pair-desktop", {}, headers)).status).toBe(403);
	expect((await gateway().browser("/request-access", {}, headers)).status).toBe(
		403,
	);
});

test("chat images require a paired browser and a stored image filename", async () => {
	const g = gateway();
	const path = "/chat-image/work/.paradev/attachments/house-0123456789ab.png";
	expect((await g.call("GET", path)).status).toBe(401);
	const token = g.devices.exchange(g.devices.pair(), "browser");
	const headers = { cookie: `__Host-paradev=${token}` };
	for (const url of [
		path.replace("house-", "../house-"),
		path.replace(".png", ".svg"),
		path.replace("0123456789ab", "notes"),
	]) {
		expect((await g.call("GET", url, { headers })).status).toBe(403);
	}
});

test("mobile assets are available but stopping a turn needs a cookie and exact origin", async () => {
	const web = new URL("https://mobile.example.com");
	const calls: string[] = [];
	const backend = createServer((req, res) => {
		calls.push(`${req.method} ${req.url}`);
		req.resume();
		res.writeHead(200, { "content-type": "application/json" });
		res.end("{}");
	});
	servers.push(backend);
	await new Promise<void>((resolve) => backend.listen(0, "127.0.0.1", resolve));
	const g = gateway(
		web,
		`http://127.0.0.1:${(backend.address() as AddressInfo).port}`,
	);
	const headers = { host: web.host, origin: web.origin };
	for (const path of [
		"/message.js",
		"/recovery.js",
		"/mobile.js",
		"/navigation.js",
		"/interaction.js",
		"/manifest.webmanifest",
		"/icon-192.png",
		"/icon-512.png",
	]) {
		const res = await g.call("GET", path, { headers });
		expect(res.status).toBe(200);
		expect(res.headers["cache-control"]).toBe("no-store");
	}
	expect((await g.browser("/stop", {}, headers)).status).toBe(401);
	const { cookie } = await approvedCookie(g);
	expect(
		(
			await g.browser(
				"/stop",
				{},
				{ ...headers, cookie, origin: origin.origin },
			)
		).status,
	).toBe(403);
	expect(calls).toEqual([]);
	expect(
		(
			await g.browser(
				"/stop",
				{ sessionId: "s", commandId: "cmd", turnId: "t" },
				{ ...headers, cookie },
			)
		).status,
	).toBe(200);
	expect(calls).toEqual(["POST /chat-v3/trpc/cancelTurn"]);
	for (const [path, procedure] of Object.entries({
		mode: "setMode",
		config: "setConfigOption",
		removeQueued: "removeQueuedPrompt",
		steerQueued: "steerQueuedPrompt",
		resumeQueue: "resumeQueue",
		respondToLimit: "respondToUsageLimit",
		recover: "recoverTurn",
	})) {
		expect((await g.browser(`/${path}`, {}, headers)).status).toBe(401);
		expect(
			(
				await g.browser(
					`/${path}`,
					{},
					{ ...headers, cookie, origin: origin.origin },
				)
			).status,
		).toBe(403);
		expect(
			(await g.browser(`/${path}`, {}, { ...headers, cookie })).status,
		).toBe(200);
		expect(calls.at(-1)).toBe(`POST /chat-v3/trpc/${procedure}`);
	}
	for (const [path, method] of Object.entries({
		addFolder: "projectFolders.add",
		createGroup: "project.createGroup",
		removeFolder: "projectFolders.remove",
		folderWorktrees: "projectFolders.setIsolate",
		isolateFolder: "projectFolders.isolate",
		switchAccount: "usage.switchChatAccount",
	})) {
		expect((await g.browser(`/${path}`, {}, headers)).status).toBe(401);
		expect(
			(
				await g.browser(
					`/${path}`,
					{},
					{ ...headers, cookie, origin: origin.origin },
				)
			).status,
		).toBe(403);
		expect(
			(await g.browser(`/${path}`, {}, { ...headers, cookie })).status,
		).toBe(200);
		expect(calls.at(-1)).toBe(`POST /trpc/${method}`);
	}
	for (const [path, procedure] of [
		["chat", "chat-v3/trpc/getSession"],
		["gitStatus", "trpc/git.getStatus"],
		["branches", "trpc/git.listBranches"],
		["files", "trpc/filesystem.searchFiles"],
		["projectFolders", "trpc/projectFolders.list"],
		["workspaceFolders", "trpc/projectFolders.listForWorkspace"],
		["limitAccounts", "trpc/usage.chatAccounts"],
	]) {
		expect((await g.browser(`/${path}`, {}, headers)).status).toBe(401);
		expect(
			(await g.browser(`/${path}`, {}, { ...headers, cookie })).status,
		).toBe(200);
		expect(calls.at(-1)?.split("?")[0]).toBe(`GET /${procedure}`);
	}
});
