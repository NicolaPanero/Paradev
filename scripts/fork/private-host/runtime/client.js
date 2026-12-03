const el = (id) => document.getElementById(id);
const uuid = () => crypto.randomUUID();
let sessions = [];
let busy = false;
let generation = 0;
async function api(name, data = {}) {
	const response = await fetch(`/${name}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(data),
	});
	if (response.status === 401) {
		el("dashboard").hidden = true;
		el("pairing").hidden = false;
	}
	const body = await response.text();
	let parsed;
	try {
		parsed = JSON.parse(body);
	} catch {
		throw Error(body);
	}
	if (!response.ok)
		throw Error(
			parsed.error?.json?.message ??
				parsed.error?.message ??
				"Host request failed",
		);
	return parsed.result?.data?.json ?? parsed.result?.data ?? parsed;
}
function select(id, options, preferred) {
	const input = el(id);
	input.replaceChildren(
		...options.map(([value, name]) => new Option(name, value)),
	);
	if (options.some(([value]) => value === preferred)) input.value = preferred;
}
async function load(preferredWorkspace, preferredSession) {
	const [workspaces, agents] = await Promise.all([
		api("workspaces"),
		api("agents"),
	]);
	select(
		"workspace",
		workspaces.map((w) => [w.id, w.name]),
		preferredWorkspace,
	);
	select(
		"agent",
		agents
			.filter((a) => ["codex", "claude"].includes(a.presetId))
			.map((a) => [a.id, a.label]),
		el("agent").value,
	);
	el("pairing").hidden = true;
	el("dashboard").hidden = false;
	el("patch").textContent = "";
	await list(preferredSession);
}
async function list(preferred) {
	const workspaceId = el("workspace").value;
	sessions = workspaceId ? await api("chats", { workspaceId }) : [];
	select(
		"session",
		sessions.map((s) => [s.sessionId, s.title ?? s.harness]),
		preferred,
	);
	await history();
}
let stream, retry, before;
let items = new Map();
let cursor = null;
const pendingKey = "paradev-pending-command";

async function history() {
	const current = ++generation;
	clearTimeout(retry);
	if (stream) {
		stream.onclose = null;
		stream.close();
		stream = null;
	}
	items = new Map();
	before = null;
	cursor = null;
	const sessionId = el("session").value;
	sessionStorage.setItem("workspace", el("workspace").value);
	sessionStorage.setItem("session", sessionId);
	render(sessionId);
	if (!sessionId) return;
	const page = await api("history", { sessionId, limit: 200 });
	if (current !== generation) return;
	if (!page.ok) throw Error(page.reset);
	for (const envelope of page.envelopes) apply(envelope);
	before = page.nextBefore;
	render(sessionId);
	function listen() {
		if (current !== generation) return;
		const url = new URL(
			`/stream/${encodeURIComponent(sessionId)}`,
			location.origin,
		);
		url.protocol = "wss:";
		if (cursor) url.searchParams.set("since", `${cursor.epoch}:${cursor.seq}`);
		stream = new WebSocket(url);
		stream.onmessage = ({ data }) => {
			if (current !== generation) return;
			const envelope = JSON.parse(data);
			if (envelope.reset) {
				history().catch(report);
				return;
			}
			apply(envelope);
			render(sessionId);
		};
		stream.onclose = () => {
			if (current === generation) retry = setTimeout(listen, 2000);
		};
	}
	listen();
}
function apply(envelope) {
	if (envelope.cursor) {
		if (
			cursor?.epoch === envelope.cursor.epoch &&
			cursor.seq >= envelope.cursor.seq
		)
			return;
		cursor = envelope.cursor;
	}
	const item = envelope.event?.item;
	if (item) items.set(item.id, item);
	const delta = envelope.delta;
	if (delta?.type === "text") {
		const previous = items.get(delta.itemId) ?? {
			id: delta.itemId,
			kind: "agent_message",
			text: "",
		};
		items.set(delta.itemId, {
			...previous,
			text: (previous.text ?? "") + delta.append,
		});
	}
}
const hostMessages = {
	account_selection_unavailable:
		"This agent has no account on the host. In the Mac app, choose Manage agent accounts in the private host settings, then Add account, and run the sign-in command in a terminal of a workspace on this host.",
};
function report(e) {
	el("status").textContent = hostMessages[e.message] ?? e.message;
}
function render(sessionId) {
	el("older").hidden = !before;
	const rows = [];
	for (const item of items.values()) {
		if (
			![
				"user_message",
				"agent_message",
				"approval_request",
				"notice",
				"tool_call",
			].includes(item.kind)
		)
			continue;
		const row = document.createElement("article");
		const title = document.createElement("strong");
		title.textContent =
			item.kind === "user_message"
				? "You"
				: item.kind === "agent_message"
					? "Agent"
					: (item.title ?? item.kind);
		const body = document.createElement("pre");
		const text =
			item.text ??
			item.reason ??
			item.message ??
			item.content?.map((c) => c.text ?? c.name ?? c.output ?? "").join("\n") ??
			"";
		body.textContent = hostMessages[text.trim()] ?? text;
		row.append(title, body);
		if (item.kind === "approval_request" && item.status === "pending") {
			const choices = item.options?.map((option) => [
				option.label,
				{ type: "option", optionId: option.optionId },
			]) ?? [
				["Allow once", { type: "accept" }],
				["Decline", { type: "decline" }],
			];
			for (const [label, decision] of choices) {
				const button = document.createElement("button");
				button.type = "button";
				button.textContent = label;
				button.onclick = () =>
					run(() =>
						api("respond", {
							sessionId,
							commandId: uuid(),
							approvalId: item.id,
							decision,
						}),
					);
				row.append(button);
			}
		}
		rows.push(row);
	}
	el("transcript").replaceChildren(...rows);
}
el("older").onclick = () =>
	run(async () => {
		const sessionId = el("session").value;
		const current = generation;
		const page = await api("history", { sessionId, before, limit: 200 });
		if (generation !== current || !page.ok) return;
		const older = new Map();
		for (const envelope of page.envelopes) {
			const item = envelope.event.item;
			if (item) older.set(item.id, item);
		}
		items = new Map([...older, ...items]);
		before = page.nextBefore;
		render(sessionId);
	});
el("diff").onclick = () =>
	run(async () => {
		const workspaceId = el("workspace").value;
		const patches = await Promise.all(
			["staged", "unstaged"].map((category) =>
				api("diff", { workspaceId, category }),
			),
		);
		el("patch").textContent =
			patches
				.map((p) => p.patch)
				.filter(Boolean)
				.join("\n") || "No tracked changes";
	});
async function operation(key, action) {
	let pending = JSON.parse(sessionStorage.getItem(pendingKey) ?? "null");
	if (!pending || pending.key !== key) {
		pending = {
			key,
			commandId: uuid(),
			transferId: uuid(),
			terminalId: uuid(),
		};
		sessionStorage.setItem(pendingKey, JSON.stringify(pending));
	}
	const result = await action(pending);
	sessionStorage.removeItem(pendingKey);
	return result;
}
async function run(action) {
	if (busy) return;
	busy = true;
	el("status").textContent = "";
	try {
		await action();
	} catch (e) {
		el("status").textContent = hostMessages[e.message] ?? e.message;
	} finally {
		busy = false;
	}
}
function form(id, action) {
	el(id).onsubmit = (e) => {
		e.preventDefault();
		run(() => action(new FormData(e.target)));
	};
}
form("pairing", async (data) => {
	await api("pair", { code: data.get("code").trim() });
	el("pairing").reset();
	await load();
});
form("repo", async (data) => {
	const path = data.get("path").trim();
	const project = await api("importRepo", {
		name: path.split("/").filter(Boolean).at(-1),
		mode: { kind: "importLocal", repoPath: path },
	});
	let workspace = (await api("workspaces")).find(
		(w) =>
			w.projectId === project.projectId && w.worktreePath === project.repoPath,
	);
	if (!workspace) {
		await api("openWorkspace", {
			projectId: project.projectId,
			checkout: "local",
		});
		workspace = (await api("workspaces")).find(
			(w) =>
				w.projectId === project.projectId &&
				w.worktreePath === project.repoPath,
		);
	}
	await load(workspace?.id);
});
async function start(transfer) {
	const workspaceId = el("workspace").value;
	if (!workspaceId) throw Error("Open a workspace first.");
	const target = (await api("agents")).find((a) => a.id === el("agent").value);
	if (!target) throw Error("Select an agent.");
	await operation(
		[workspaceId, target.id, transfer ? el("session").value : "new"].join("|"),
		async ({ terminalId, commandId, transferId }) => {
			const input = {
				workspaceId,
				commandId,
				terminalId,
				harness: `${target.presetId}-acp`,
				agentConfigId: target.id,
			};
			if (transfer) {
				const source = sessions.find(
					(s) => s.sessionId === el("session").value,
				);
				if (
					!source?.harnessSessionId ||
					!(source.terminalId ?? source.launchTerminalId) ||
					source.status !== "idle"
				)
					throw Error("Wait for a completed turn before switching agents.");
				const sourceConfigId =
					source.agentConfigId ??
					(await api("agents")).find(
						(a) => `${a.presetId}-acp` === source.harness,
					)?.id;
				let result;
				try {
					result = await api("transfer", {
						workspaceId,
						transferId,
						sourceTerminalId: source.terminalId ?? source.launchTerminalId,
						sourceSessionId: source.harnessSessionId,
						sourceConfigId,
						targetConfigId: target.id,
						targetTerminalId: terminalId,
					});
				} catch (error) {
					if (error.message !== "transfer_already_recorded") throw error;
					let cursor;
					do {
						const page = await api("lineage", {
							workspaceId,
							limit: 100,
							cursor,
						});
						const edge = page.items.find(
							(edge) =>
								edge.id === transferId &&
								edge.target.lastTerminalId === terminalId,
						);
						if (edge) {
							result = { targetSessionId: edge.target.sessionId };
							break;
						}
						cursor = page.nextCursor;
					} while (cursor);
					if (!result) throw error;
				}
				input.resume = { harnessSessionId: result.targetSessionId };
				input.strictResume = true;
			}
			const created = await api("start", input);
			await list(created.sessionId);
		},
	);
}
el("new").onclick = () => run(() => start(false));
el("transfer").onclick = () =>
	run(async () => {
		const id = el("session").value;
		await list(id);
		await start(true);
	});
el("workspace").onchange = () => run(() => list());
el("session").onchange = () => run(history);
form("composer", async (data) => {
	let sessionId = el("session").value;
	if (!sessionId) throw Error("Open a chat first.");
	const source = sessions.find((s) => s.sessionId === sessionId);
	if (source && !source.live) {
		if (!source.harnessSessionId)
			throw Error("No saved agent session to resume.");
		const resumed = await operation(
			`resume|${sessionId}`,
			({ commandId, terminalId }) =>
				api("start", {
					workspaceId: el("workspace").value,
					commandId,
					terminalId: source.launchTerminalId ?? terminalId,
					harness: source.harness,
					agentConfigId: source.agentConfigId ?? undefined,
					resume: {
						harnessSessionId: source.harnessSessionId,
						replacesSessionId: sessionId,
					},
					strictResume: true,
				}),
		);
		sessionId = resumed.sessionId;
		await list(sessionId);
	}
	const content = [];
	const text = data.get("message").trim();
	if (text) content.push({ type: "text", text });
	const file = data.get("attachment");
	if (file?.name) {
		if (file.size > 8 * 1024 * 1024)
			throw Error("Maximum attachment size: 8 MiB");
		const encoded = await new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onerror = () => reject(reader.error);
			reader.onload = () => resolve(reader.result.split(",")[1]);
			reader.readAsDataURL(file);
		});
		const uploaded = await api("upload", {
			data: { kind: "base64", data: encoded },
			mediaType: file.type,
			originalFilename: file.name,
		});
		content.push({
			type: "attachment",
			attachmentId: uploaded.attachmentId,
			name: file.name,
			mimeType: uploaded.mediaType,
			sizeBytes: file.size,
		});
	}
	if (!content.length) throw Error("Enter a message or attach a file.");
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(
			JSON.stringify([text, file?.name, file?.size, file?.lastModified]),
		),
	);
	await operation(
		`${sessionId}|${Array.from(new Uint8Array(digest)).join("-")}`,
		({ commandId }) =>
			api("send", { sessionId, commandId, clientId: commandId, content }),
	);
	el("composer").reset();
});
el("discover").onclick = () =>
	run(async () => {
		const workspaceId = el("workspace").value;
		const agent = (await api("agents")).find((a) => a.id === el("agent").value);
		if (!workspaceId || !agent)
			throw Error("Select a workspace and an agent first.");
		const harness = `${agent.presetId}-acp`;
		const result = await api("discover", {
			workspaceId,
			harness,
			agentConfigId: agent.id,
		});
		const choices = el("native-sessions");
		choices.replaceChildren();
		if (!result.sessions?.length) {
			choices.textContent = "No native sessions found.";
			return;
		}
		for (const session of result.sessions) {
			const button = document.createElement("button");
			button.type = "button";
			button.textContent = session.title ?? session.sessionId;
			button.onclick = () =>
				run(async () => {
					const created = await operation(
						`import|${session.sessionId}`,
						({ commandId, terminalId }) =>
							api("start", {
								workspaceId,
								harness,
								commandId,
								terminalId,
								agentConfigId: agent.id,
								strictResume: true,
								resume: { harnessSessionId: session.sessionId },
							}),
					);
					choices.replaceChildren();
					await list(created.sessionId);
				});
			choices.append(button);
		}
	});
document.addEventListener("visibilitychange", () => {
	if (!document.hidden && !el("dashboard").hidden)
		run(() => load(el("workspace").value, el("session").value));
});
await run(() =>
	load(sessionStorage.getItem("workspace"), sessionStorage.getItem("session")),
);
