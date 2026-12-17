import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { get, request } from "node:http";
import { join } from "node:path";

const [prefix, repository] = process.argv.slice(2);
const origin = "https://smoke.example.ts.net";
const headers = {
	host: new URL(origin).host,
	origin,
	"content-type": "application/json",
};
const cli = (...args) =>
	execFileSync(
		process.execPath,
		[join(prefix, "share/private-host/server.mjs"), ...args],
		{ encoding: "utf8" },
	).trim();
const call = (path, data, extra = {}, method = "POST") =>
	new Promise((resolve, reject) => {
		const req = request(
			{
				hostname: "127.0.0.1",
				port: 48270,
				path,
				method,
				headers: { ...headers, ...extra },
			},
			(res) => {
				let text = "";
				res.setEncoding("utf8");
				res.on("data", (chunk) => (text += chunk));
				res.on("end", () =>
					resolve({ status: res.statusCode, headers: res.headers, text }),
				);
			},
		);
		req.on("error", reject);
		req.end(method === "GET" ? undefined : JSON.stringify(data));
	});
function decode(response) {
	assert.equal(response.status, 200, response.text);
	const body = JSON.parse(response.text);
	return body.result?.data?.json ?? body.result?.data ?? body;
}
assert.equal((await call("/workspaces", {})).status, 401);
const pairing = cli("pair");
assert.equal(
	(await call("/pair", { code: pairing }, { origin: "https://other.invalid" }))
		.status,
	403,
);
const response = await call("/pair", { code: pairing });
decode(response);
assert.equal((await call("/pair", { code: pairing })).status, 403);
const setCookie = response.headers["set-cookie"][0];
assert.match(setCookie, /HttpOnly; SameSite=Strict/);
const cookie = setCookie.split(";")[0];
const rpc = async (name, data = {}) =>
	decode(await call(`/${name}`, data, { cookie }));
const agents = await rpc("agents");
assert(agents.some((a) => a.presetId === "claude"));
assert(agents.some((a) => a.presetId === "codex"));
assert(
	Array.isArray(await rpc("accounts", { agent: "claude", isolated: true })),
);
const project = await rpc("importRepo", {
	name: "smoke",
	mode: { kind: "importLocal", repoPath: repository },
});
let workspace = (await rpc("workspaces")).find(
	(row) => row.projectId === project.projectId && row.type === "local",
);
if (!workspace) {
	await rpc("openWorkspace", {
		projectId: project.projectId,
		checkout: "local",
	});
	workspace = (await rpc("workspaces")).find(
		(row) => row.projectId === project.projectId && row.type === "local",
	);
}
assert(workspace);
assert(
	Array.isArray(await rpc("sessionAccounts", { workspaceId: workspace.id })),
);
assert(Array.isArray(await rpc("chats", { workspaceId: workspace.id })));
assert(Array.isArray(await rpc("chats", { limit: 200 })));
const scratch = join(process.env.HOME, `folders-${randomUUID()}`);
const plain = join(scratch, "Design notes");
const repo = join(scratch, "library");
mkdirSync(plain, { recursive: true });
writeFileSync(join(plain, "brief.txt"), "notes");
execFileSync("git", ["clone", "-q", repository, repo]);
const main = join(scratch, "Main");
mkdirSync(main);
const group = await rpc("createGroup", {
	name: "Mixed folders",
	primaryPath: main,
	initIfNeeded: true,
	folders: [plain, repo],
});
assert.equal(group.repoPath, main);
const grouped = await rpc("openWorkspace", {
	projectId: group.projectId,
	checkout: "local",
});
const linked = await rpc("workspaceFolders", {
	workspaceId: grouped.workspace.id,
});
assert.deepEqual(
	linked.map((f) => [f.path, f.isGitRepo]),
	[
		[plain, false],
		[repo, true],
	],
);
const projectId = project.projectId;
const notes = await rpc("addFolder", { projectId, path: plain });
const library = await rpc("addFolder", { projectId, path: repo });
const attached = await rpc("projectFolders", { projectId });
assert.equal(attached.find((f) => f.id === notes.id).isGitRepo, false);
assert.equal(attached.find((f) => f.id === library.id).isGitRepo, true);
await rpc("folderWorktrees", { id: library.id, isolateInWorktrees: false });
const branches = await rpc("branches", { workspaceId: workspace.id });
const head = branches.branches.find((branch) => branch.isHead);
assert(head);
const branch = `fork/mobile-${randomUUID().slice(0, 8)}`;
const input = {
	id: randomUUID(),
	projectId: project.projectId,
	checkout: "worktree",
	name: "Mobile",
	branch,
	baseBranch: head.name,
	runSetup: false,
};
const created = await rpc("openWorkspace", input);
assert.equal(created.workspace.id, input.id);
assert.equal(created.workspace.type, "worktree");
assert.equal((await rpc("openWorkspace", input)).workspace.id, input.id);
const workspaceId = created.workspace.id;
const extras = await rpc("workspaceFolders", { workspaceId });
const plainFolder = extras.find((f) => f.id === notes.id);
assert.equal(plainFolder.path, plain);
assert.equal(plainFolder.isolated, false);
assert.equal(extras.find((f) => f.id === library.id).isolated, false);
const found = await rpc("files", {
	workspaceId: plainFolder.workspaceKey,
	query: "brief",
	limit: 8,
});
assert(found.matches.some((match) => match.relativePath === "brief.txt"));
await rpc("folderWorktrees", { id: library.id, isolateInWorktrees: true });
assert(
	(await rpc("isolateFolder", { workspaceId, folderId: library.id })).isolated,
);
const checkout = (await rpc("workspaceFolders", { workspaceId })).find(
	(f) => f.id === library.id,
);
assert(checkout.isolated);
assert.notEqual(checkout.path, repo);
writeFileSync(join(checkout.path, "tracked"), "isolated change");
assert(
	(
		await rpc("gitStatus", { workspaceId: checkout.workspaceKey })
	).unstaged.some((f) => f.path === "tracked"),
);
await rpc("removeFolder", { id: notes.id });
assert.equal(readFileSync(join(plain, "brief.txt"), "utf8"), "notes");
assert(
	!(await rpc("projectFolders", { projectId })).some((f) => f.id === notes.id),
);
const standalone = await rpc("newSession", { id: randomUUID() });
assert.equal(standalone.workspace.type, "session");
assert(
	(await rpc("workspaces")).some((row) => row.id === created.workspace.id),
);
const files = await rpc("files", {
	workspaceId: workspace.id,
	query: "tracked",
	limit: 8,
	includeHidden: false,
});
assert(files.matches.some((file) => file.relativePath === "tracked"));
writeFileSync(join(repository, "tracked"), "changed\n");
writeFileSync(join(repository, "new-file"), "new line\n");
const status = await rpc("gitStatus", { workspaceId: workspace.id });
assert(
	status.unstaged.some(
		(file) => file.path === "new-file" && file.status === "untracked",
	),
);
assert.match(
	(
		await rpc("diff", {
			workspaceId: workspace.id,
			category: "unstaged",
			paths: [":(literal)new-file"],
			untrackedPaths: ["new-file"],
		})
	).patch,
	/\+new line/,
);
assert.match(
	(await rpc("diff", { workspaceId: workspace.id, category: "unstaged" }))
		.patch,
	/\+changed/,
);
const gif = await rpc("upload", {
	data: {
		kind: "base64",
		data: "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
	},
	mediaType: "image/gif",
	originalFilename: "pixel.gif",
});
const imagePath = `/attachment-image/${gif.attachmentId}`;
assert.equal((await call(imagePath, undefined, {}, "GET")).status, 401);
const image = await call(imagePath, undefined, { cookie }, "GET");
assert.equal(image.status, 200, image.text);
assert.match(image.headers["content-type"], /^image\/gif/);
assert(image.text.startsWith("GIF89a"));
for (const [originalFilename, mediaType] of [
	["test.txt", "text/plain"],
	["report.pdf", "application/pdf"],
	["archive.zip", "application/zip"],
	["photo.heic", "application/octet-stream"],
	["LICENSE", "application/octet-stream"],
]) {
	const uploaded = await rpc("upload", {
		data: { kind: "base64", data: "aGVsbG8=" },
		mediaType,
		originalFilename,
	});
	assert(uploaded.attachmentId);
	assert.equal(
		(
			await call(
				`/attachment-image/${uploaded.attachmentId}`,
				undefined,
				{ cookie },
				"GET",
			)
		).status,
		404,
	);
	assert.equal(uploaded.originalFilename, originalFilename);
	assert.equal(uploaded.mediaType, mediaType);
	assert.equal(uploaded.sizeBytes, 5);
}
const sourceSessionId = randomUUID();
const sourceDir = join(
	process.env.HOME,
	".claude",
	"projects",
	repository.replace(/[^a-zA-Z0-9]/g, "-"),
);
mkdirSync(sourceDir, { recursive: true });
mkdirSync(join(process.env.HOME, ".codex", "sessions"), { recursive: true });
const reference = join(sourceDir, `${sourceSessionId}.jsonl`);
const constraint = "Use the violet config file.";
let parentUuid = null;
const turns = `${[
	["user", constraint],
	["assistant", "Understood."],
]
	.map(([role, content]) => {
		const uuid = randomUUID();
		const entry = {
			type: role,
			uuid,
			parentUuid,
			sessionId: sourceSessionId,
			cwd: repository,
			timestamp: new Date().toISOString(),
			message: { role, content },
		};
		parentUuid = uuid;
		return JSON.stringify(entry);
	})
	.join("\n")}\n`;
writeFileSync(reference, turns);
const moved = await rpc("transfer", {
	workspaceId: workspace.id,
	transferId: randomUUID(),
	sourceTerminalId: randomUUID(),
	sourceSessionId,
	sourceConfigId: agents.find((a) => a.presetId === "claude").id,
	targetConfigId: agents.find((a) => a.presetId === "codex").id,
	targetTerminalId: randomUUID(),
	sourceExternal: true,
});
assert.notEqual(moved.targetSessionId, sourceSessionId);
assert(readFileSync(moved.reference, "utf8").includes(constraint));
assert.equal(readFileSync(reference, "utf8"), turns);
const native = decode(await call("/pair-desktop", { code: cli("pair") }));
const admin = { origin: "null", authorization: `Bearer ${native.token}` };
const browserRequest = decode(await call("/request-access", {}));
const pendingAccess = await call("/check-access", {
	ticket: browserRequest.ticket,
});
assert.equal(decode(pendingAccess).status, "pending");
assert.equal(
	pendingAccess.headers["set-cookie"]?.some((value) =>
		value.startsWith("__Host-paradev="),
	) ?? false,
	false,
);
const access = () => call("/browser-access", {}, admin, "GET").then(decode);
const pending = (await access()).pending.find(
	(row) => row.code === browserRequest.code,
);
assert.ok(pending);
const approve = `/browser-access/approve/${pending.id}`;
assert.notEqual((await call(approve, {}, { cookie })).status, 200);
decode(await call(approve, {}, admin));
const accepted = await call("/check-access", { ticket: browserRequest.ticket });
assert.equal(decode(accepted).status, "approved");
const browserCookie = accepted.headers["set-cookie"]
	.find((value) => value.startsWith("__Host-paradev="))
	.split(";")[0];
assert.equal(
	(await call("/workspaces", {}, { cookie: browserCookie })).status,
	200,
);
const browserId =
	createHash("sha256").update(browserCookie.split("=")[1]).digest("hex") +
	".browser";
assert.ok(
	(await access()).browsers.some((browser) => browser.id === browserId),
);
decode(await call(`/browser-access/revoke/${browserId}`, {}, admin));
assert.equal(
	(await call("/workspaces", {}, { cookie: browserCookie })).status,
	401,
);
assert.equal(native.protocol, 1);
assert.equal(workspace.hostId, native.organizationId);
async function nativeRequest() {
	return new Promise((resolve, reject) =>
		get(
			{
				hostname: "127.0.0.1",
				port: 48270,
				path: "/trpc/workspace.list",
				headers: {
					host: headers.host,
					origin: "null",
					authorization: `Bearer ${native.token}`,
				},
			},
			(res) => {
				res.resume();
				resolve(res.statusCode);
			},
		).on("error", reject),
	);
}
assert.equal(await nativeRequest(), 200);
await new Promise((resolve, reject) => {
	const req = request({
		hostname: "127.0.0.1",
		port: 48270,
		path: `/events?token=${native.token}`,
		headers: {
			host: headers.host,
			origin: "null",
			Upgrade: "websocket",
			Connection: "Upgrade",
			"Sec-WebSocket-Key": randomBytes(16).toString("base64"),
			"Sec-WebSocket-Version": "13",
		},
	});
	req.once("upgrade", (res, socket) => {
		socket.destroy();
		assert.equal(res.statusCode, 101);
		resolve();
	});
	req.on("response", (res) => {
		res.resume();
		reject(Error(`Upgrade failed: ${res.statusCode}`));
	});
	req.on("error", reject);
	req.end();
});
const id = (token) => createHash("sha256").update(token).digest("hex");
cli("revoke", `${id(native.token)}.desktop`);
assert.equal(await nativeRequest(), 403);
cli("revoke", `${id(cookie.split("=")[1])}.browser`);
assert.equal((await call("/workspaces", {}, { cookie })).status, 401);
console.log(
	"Passed pairing, replay, origin, agent profiles, project, workspace, chat list, attachment, Git diff, Claude-to-Codex transcript transfer, native HTTP, WebSocket, browser approval and revocation.",
);
