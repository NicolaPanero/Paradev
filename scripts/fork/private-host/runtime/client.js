import { diffText, formattedReply } from "./message.js";
import { prepareFile, Timeline, uploadFiles, validateFiles } from "./mobile.js";

const el = (id) => document.getElementById(id);
const uuid = () => crypto.randomUUID();
let sessions = [];
let allWorkspaces = [];
let agents = [];
let busy = false;
let generation = 0;
class Unauthorized extends Error {}
async function api(name, data = {}) {
	const response = await fetch(`/${name}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(data),
	});
	if (response.status === 401) {
		showAccess();
		throw new Unauthorized("Pair this device");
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
function renderLaunchOptions(id) {
	const select = el(id);
	const options = Array.from(select.options, (option) => {
		const label = option.text;
		const input = node("input", {
			type: "radio",
			name: `launch-${id}`,
			value: option.value,
		});
		input.checked = option.selected;
		input.disabled = select.disabled;
		input.onchange = () => {
			select.value = option.value;
			select.dispatchEvent(new Event("change"));
		};
		let mark;
		if (id === "agent") {
			mark = agentLogo(agents.find((a) => a.id === option.value)?.presetId);
		} else if (!option.value) {
			mark = node(
				"span",
				{ class: "account-avatar", "aria-hidden": "true" },
				icon("host"),
			);
		} else {
			const name = label.split("@")[0];
			const words = name.split(/[\s._-]+/).filter(Boolean);
			const initials =
				words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2);
			mark = node(
				"span",
				{ class: "account-avatar", "aria-hidden": "true" },
				initials.toUpperCase(),
			);
		}
		return node(
			"label",
			{ class: "launch-choice", "data-value": option.value },
			input,
			mark,
			node("span", { class: "choice-name" }, label),
			node("span", { class: "choice-check", "aria-hidden": "true" }, "✓"),
		);
	});
	el(`${id}-options`).replaceChildren(...options);
	if (!options.length && id === "agent")
		el("agent-options").textContent = "No agents available on this host.";
	if (id === "agent") showLaunchMode();
}
function agentLogo(preset) {
	const mark = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	const use = document.createElementNS(mark.namespaceURI, "use");
	use.setAttribute("href", `#logo-${preset}`);
	mark.append(use);
	mark.setAttribute("aria-hidden", "true");
	mark.setAttribute("class", `agent-mark ${preset}`);
	return mark;
}
function chatAgent() {
	const chat = sessions.find((s) => s.sessionId === el("session").value);
	if (!chat) return;
	const preset = chat.harness?.replace(/-acp$/, "");
	const config =
		agents.find((a) => a.id === chat.agentConfigId) ??
		agents.find((a) => a.presetId === preset);
	if (!config && !preset) return;
	return {
		chat,
		id: config?.id,
		preset: config?.presetId ?? preset,
		label: config?.label ?? preset ?? "Agent",
	};
}
function showChatAgent() {
	const picker = el("session");
	el("current-chat-title").textContent = picker.selectedOptions[0]?.text ?? "";
	el("drawer-chats").hidden = !sessions.length;
	el("chat-list").replaceChildren(
		...sessions.map((chat) =>
			node(
				"button",
				{
					type: "button",
					"aria-current": chat.sessionId === picker.value ? "true" : null,
					onclick: () => {
						navigationDrawer.close();
						if (busy || chat.sessionId === picker.value) return;
						picker.value = chat.sessionId;
						picker.dispatchEvent(new Event("change"));
					},
				},
				icon("chat"),
				node(
					"span",
					{},
					chat.title ?? chat.harness,
					node(
						"small",
						{ class: "chat-meta" },
						[
							chat.harness?.replace(/-acp$/, ""),
							chat.status?.replaceAll("_", " "),
						]
							.filter(Boolean)
							.join(" · "),
					),
				),
			),
		),
	);
	const current = chatAgent();
	const chip = el("switch-agent");
	chip.hidden = !current;
	if (!current) return;
	chip.setAttribute(
		"aria-label",
		`${current.label}. Continue this chat with another agent`,
	);
	chip.replaceChildren(
		agentLogo(current.preset),
		node("span", { class: "chip-label" }, current.label),
		icon("swap"),
	);
}
const launcher = el("launcher");
function showLaunchMode() {
	const switching = launcher.dataset.mode === "switch";
	const current = switching && chatAgent();
	const target = agents.find((a) => a.id === el("agent").value);
	el("launch-title").textContent = switching
		? "Continue this chat"
		: "New chat";
	el("agent-legend").textContent = switching ? "Continue with" : "Agent";
	el("transfer").textContent = `Continue with ${target?.label ?? "agent"}`;
	el("new").textContent = `Start chat with ${target?.label ?? "agent"}`;
	for (const choice of el("agent-options").children)
		choice.classList.toggle(
			"is-current",
			Boolean(current) && choice.dataset.value === current.id,
		);
	el("switch-wait").hidden = !current || current.chat.status === "idle";
	launchPending(el("model").disabled);
}
function openLauncher(mode) {
	const current = mode === "switch" && chatAgent();
	launcher.dataset.mode = current ? "switch" : "new";
	el("launch-error").textContent = "";
	el("native-sessions").replaceChildren();
	el("launch-workspace").textContent = el("workspace-name").textContent;
	if (current) {
		el("switch-from").replaceChildren(
			agentLogo(current.preset),
			node(
				"span",
				{ class: "switch-chat" },
				node("b", {}, current.chat.title ?? "Current chat"),
				node("small", {}, `Now with ${current.label}`),
			),
		);
		const other = Array.from(el("agent").options).find(
			(option) => option.value !== current.id,
		);
		if (el("agent").value === current.id && other) {
			el("agent").value = other.value;
			el("agent").dispatchEvent(new Event("change"));
			renderLaunchOptions("agent");
		}
	}
	showLaunchMode();
	launcher.showModal();
}
for (const trigger of document.querySelectorAll(".launch-chat"))
	trigger.onclick = () => openLauncher("new");
el("switch-agent").onclick = () => openLauncher("switch");
el("close-launch").onclick = () => launcher.close();
async function load(preferredWorkspace, preferredSession) {
	const [workspaces, configs] = await Promise.all([
		api("workspaces"),
		api("agents"),
	]);
	agents = configs;
	allWorkspaces = workspaces;
	select(
		"workspace",
		workspaces.map((w) => [w.id, w.name]),
		preferredWorkspace,
	);
	showWorkspaceName();
	select(
		"agent",
		agents
			.filter((a) => ["codex", "claude"].includes(a.presetId))
			.map((a) => [a.id, a.label]),
		el("agent").value,
	);
	renderLaunchOptions("agent");
	endRequest();
	el("access").hidden = true;
	el("dashboard").hidden = false;
	if (!workspaces.length && phoneLayout.matches) openNavigation();
	el("patch").textContent = "";
	choices().catch(report);
	await list(preferredSession);
}
const choicesKey = "paradev-launch-choices";
let choiceRun = 0;
function savedChoices() {
	try {
		return JSON.parse(localStorage.getItem(choicesKey) ?? "{}") ?? {};
	} catch {
		return {};
	}
}
function rememberChoice(name) {
	const agent = el("agent").value;
	if (!agent) return;
	const saved = savedChoices();
	saved[agent] = { ...saved[agent], [name]: el(name).value };
	for (const key of Object.keys(saved).slice(0, -8)) delete saved[key];
	localStorage.setItem(choicesKey, JSON.stringify(saved));
}
function launchPending(pending) {
	const current = chatAgent();
	el("new").disabled = pending;
	el("transfer").disabled =
		pending || !current || current.chat.status !== "idle";
}
async function choices() {
	const id = ++choiceRun;
	const agent = agents.find((a) => a.id === el("agent").value);
	launchPending(true);
	el("account").disabled = true;
	select("account", [["", "Host default"]], "");
	renderLaunchOptions("account");
	select("model", [["", "Default model"]], "");
	el("model").disabled = true;
	if (!agent) return;
	const preferred = savedChoices()[agent.id] ?? {};
	try {
		const accounts = await api("accounts", {
			agent: agent.presetId,
			isolated: true,
		});
		if (id !== choiceRun) return;
		select(
			"account",
			[
				["", "Host default"],
				...accounts
					.filter((a) => a.selection && !a.reconnect)
					.map((a) => [a.selection, a.label]),
			],
			preferred.account,
		);
	} catch (error) {
		if (id !== choiceRun) return;
		report(error);
	}
	el("account").disabled = false;
	renderLaunchOptions("account");
	await models(id, agent.id, preferred.model);
}
async function models(id, agentId, preferred) {
	launchPending(true);
	select("model", [["", "Loading models…"]], "");
	el("model").disabled = true;
	try {
		const catalog = await api("models", {
			agent: agentId,
			accountSelection: el("account").value || undefined,
			workspaceId: el("workspace").value || undefined,
		});
		if (id !== choiceRun) return;
		const option = catalog.configOptions?.find((o) => o.category === "model");
		select(
			"model",
			[
				["", "Default model"],
				...(option?.options ?? []).map((o) => [o.id, o.label]),
			],
			preferred,
		);
	} catch (error) {
		if (id !== choiceRun) return;
		select("model", [["", "Default model"]], "");
		report(error);
	} finally {
		if (id === choiceRun) {
			el("model").disabled = false;
			launchPending(false);
		}
	}
}
el("agent").onchange = () => {
	showLaunchMode();
	choices().catch(report);
};
el("account").onchange = () => {
	rememberChoice("account");
	models(++choiceRun, el("agent").value, el("model").value).catch(report);
};
el("model").onchange = () => rememberChoice("model");
async function list(preferred) {
	const workspaceId = el("workspace").value;
	sessions = workspaceId ? await api("chats", { workspaceId }) : [];
	select(
		"session",
		sessions.map((s) => [s.sessionId, s.title ?? s.harness]),
		preferred,
	);
	if (!sessions.length) select("session", [["", "No chats yet"]], "");
	el("session").disabled = !sessions.length;
	el("delete-chat").disabled = !el("session").value;
	showChatAgent();
	await history();
}
let stream, retry, before, reconnect, paint, clock;
let timeline = new Timeline();
let connection = "";
let sending = "";
let stopping = "";
let echo;
let watchEnd = true;
const rows = new Map();
const pageEl = el("chat-scroll");
const pendingKey = "paradev-pending-command";

function goLatest() {
	watchEnd = true;
	pageEl.scrollTop = pageEl.scrollHeight;
	el("latest").hidden = true;
}
pageEl.onscroll = () => {
	watchEnd = pageEl.scrollHeight - pageEl.scrollTop - pageEl.clientHeight < 48;
	el("latest").hidden = watchEnd;
};
el("latest").onclick = goLatest;
function elapsed() {
	const turn = timeline.turn;
	const end = timeline.waiting
		? null
		: (turn?.completedAtMs ?? (timeline.running ? Date.now() : null));
	const seconds = end
		? Math.max(0, Math.floor((end - turn.startedAtMs) / 1000))
		: 0;
	el("elapsed").textContent =
		end && !sending
			? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
			: "";
}
function activity() {
	const label = el("turn-label");
	const online = navigator.onLine && !connection;
	const working = timeline.running || timeline.waiting || timeline.writing;
	const failed =
		timeline.turn?.status === "failed" || timeline.session?.status === "dead";
	const text = !navigator.onLine
		? "Offline · reconnecting"
		: connection ||
			sending ||
			(preparing ? "Preparing files…" : "") ||
			(stopping && stopping === timeline.turn?.id && timeline.running
				? "Stopping…"
				: timeline.label);
	if (label.textContent !== text) label.textContent = text;
	label.dataset.state = !online
		? "away"
		: failed && !working && !sending
			? "error"
			: timeline.approvals.size
				? "approval"
				: sending || working
					? "busy"
					: "ready";
	el("stop").hidden = !timeline.running;
	el("stop").disabled = !online || !!stopping;
	el("composer").querySelector(".send").disabled =
		preparing || !!sending || !online || !el("session").value;
	elapsed();
	if (timeline.running && !clock) clock = setInterval(elapsed, 1000);
	if (!timeline.running && clock) {
		clearInterval(clock);
		clock = null;
	}
}
el("stop").onclick = async () => {
	if (!timeline.running || stopping) return;
	const sessionId = el("session").value;
	const turnId = timeline.turn.id;
	stopping = turnId;
	activity();
	try {
		await api("stop", { sessionId, turnId, commandId: uuid() });
	} catch (error) {
		if (sessionId === el("session").value) report(error);
	} finally {
		if (stopping === turnId) stopping = "";
		activity();
	}
};
function disconnect() {
	clearTimeout(retry);
	if (stream) {
		stream.onmessage = stream.onclose = stream.onopen = null;
		stream.close();
		stream = null;
	}
}
function schedule() {
	if (!paint)
		paint = requestAnimationFrame(() => {
			paint = null;
			render(el("session").value);
		});
}
async function history() {
	const current = ++generation;
	disconnect();
	reconnect = null;
	cancelAnimationFrame(paint);
	paint = null;
	timeline = new Timeline();
	rows.clear();
	before = null;
	stopping = "";
	echo = null;
	el("transcript").replaceChildren();
	const sessionId = el("session").value;
	el("older").hidden = true;
	selectDraft(sessionId);
	sessionStorage.setItem("workspace", el("workspace").value);
	sessionStorage.setItem("session", sessionId);
	connection = sessionId ? "Loading chat…" : "Choose a chat";
	activity();
	if (!sessionId) return;
	let page;
	try {
		page = await api("history", { sessionId, limit: 200 });
		if (current !== generation) return;
		if (!page.ok) throw Error(page.reset);
	} catch (error) {
		if (current === generation) {
			connection = "History unavailable";
			activity();
			reconnect = () => history().catch(report);
		}
		throw error;
	}
	for (const envelope of page.envelopes) timeline.apply(envelope);
	before = page.nextBefore;
	watchEnd = true;
	render(sessionId);
	let failures = 0;
	function listen() {
		if (current !== generation) return;
		disconnect();
		connection = failures ? "Reconnecting…" : "Connecting…";
		activity();
		if (!navigator.onLine) return;
		const url = new URL(
			`/stream/${encodeURIComponent(sessionId)}`,
			location.origin,
		);
		url.protocol = "wss:";
		const { cursor } = timeline;
		if (cursor) url.searchParams.set("since", `${cursor.epoch}:${cursor.seq}`);
		stream = new WebSocket(url);
		stream.onopen = () => {
			failures = 0;
			connection = "";
			activity();
		};
		stream.onmessage = ({ data }) => {
			if (current !== generation) return;
			const envelope = JSON.parse(data);
			if (envelope.reset) {
				history().catch(report);
				return;
			}
			timeline.apply(envelope);
			schedule();
		};
		stream.onclose = () => {
			if (current !== generation) return;
			connection = "Reconnecting…";
			activity();
			retry = setTimeout(
				async () => {
					if (current !== generation) return;
					// WebSocket handshakes hide 401. Check pairing before another attempt.
					try {
						await api("chats", { workspaceId: el("workspace").value });
					} catch (error) {
						if (error instanceof Unauthorized) return;
					}
					listen();
				},
				Math.min(15000, 1000 * 2 ** failures++),
			);
		};
	}
	reconnect = listen;
	listen();
}
const hostMessages = {
	account_selection_unavailable:
		"This agent has no account on the host. In the Mac app, choose Manage agent accounts in the private host settings, then Add account, and run the sign-in command in a terminal of a workspace on this host.",
};
function report(e) {
	el(launcher.open ? "launch-error" : "status").textContent =
		hostMessages[e.message] ?? e.message;
}
function render(sessionId) {
	el("older").hidden = !before;
	for (const id of timeline.dirty) {
		const item = timeline.items.get(id);
		if (item.clientId && draft?.commandId === item.clientId && !sending) {
			drafts.delete(sessionId);
			selectDraft(sessionId);
			el("status").textContent = "";
		}
		if (echo && item.clientId === echo.id) {
			rows.set(id, echo.row);
			echo = null;
		}
		const existing = rows.get(id);
		if (
			existing &&
			item.kind === "agent_message" &&
			timeline.writing === id &&
			existing.querySelector(":scope > pre")
		) {
			const body = existing.querySelector(":scope > pre");
			const previous = body.textContent;
			if (body.firstChild && item.text.startsWith(previous))
				body.firstChild.appendData(item.text.slice(previous.length));
			else body.textContent = item.text;
			continue;
		}
		const row = messageRow(item, sessionId);
		if (!row) continue;
		if (existing) existing.replaceWith(row);
		else el("transcript").append(row);
		rows.set(id, row);
	}
	timeline.dirty.clear();
	activity();
	if (watchEnd) goLatest();
}
function messageRow(item, sessionId) {
	if (
		![
			"user_message",
			"agent_message",
			"approval_request",
			"notice",
			"tool_call",
		].includes(item.kind)
	)
		return;
	const row = document.createElement("article");
	row.dataset.kind = item.kind;
	const title = document.createElement("strong");
	title.textContent =
		item.kind === "user_message"
			? "You"
			: item.kind === "agent_message"
				? "Agent"
				: (item.title ?? item.kind);
	const body = document.createElement("pre");
	const text = String(
		item.text ??
			item.reason ??
			item.message ??
			item.content?.map((c) => c.text ?? c.name ?? c.output ?? "").join("\n") ??
			"",
	);
	body.textContent = Object.hasOwn(hostMessages, text.trim())
		? hostMessages[text.trim()]
		: text;
	if (item.kind === "tool_call") {
		const details = node(
			"details",
			{},
			node("summary", { "data-state": item.status }, item.title ?? "Tool"),
			body,
		);
		details.open = rows.get(item.id)?.querySelector("details")?.open ?? false;
		details.dataset.state = item.status;
		row.append(details);
	} else if (
		item.kind === "agent_message" &&
		timeline.writing !== item.id &&
		text &&
		text.length <= 100000
	) {
		row.append(title, formattedReply(body.textContent));
	} else row.append(title, body);
	if (item.queued) row.append(node("small", {}, "Queued"));
	for (const image of item.attachments ?? []) {
		if (image.type !== "image" || typeof image.path !== "string") continue;
		if (
			!/^\.(?:paradev|superset)\/attachments\/[\w.-]+-[a-f0-9]{12}\.(?:png|jpe?g|webp|gif|avif)$/i.test(
				image.path,
			)
		)
			continue;
		const link = document.createElement("a");
		link.className = "chat-image";
		link.href = `/chat-image/${encodeURIComponent(el("workspace").value)}/${image.path}`;
		link.target = "_blank";
		link.rel = "noopener";
		const preview = document.createElement("img");
		preview.loading = "lazy";
		preview.alt = image.alt || image.path.split("/").pop();
		preview.onload = () => {
			if (watchEnd && preview.isConnected) goLatest();
		};
		preview.src = link.href;
		link.append(preview);
		row.append(link);
	}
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
	return row;
}
el("older").onclick = () =>
	run(async () => {
		const sessionId = el("session").value;
		const current = generation;
		const page = await api("history", { sessionId, before, limit: 200 });
		if (current !== generation || !page.ok) return;
		const older = new Map();
		for (const envelope of page.envelopes) {
			const item = envelope.event.item;
			if (item && !timeline.items.has(item.id)) older.set(item.id, item);
		}
		const fragment = document.createDocumentFragment();
		for (const [id, item] of older) {
			timeline.items.set(id, item);
			const row = messageRow(item, sessionId);
			if (row) {
				rows.set(id, row);
				fragment.append(row);
			}
		}
		before = page.nextBefore;
		const height = pageEl.scrollHeight,
			top = pageEl.scrollTop;
		el("transcript").prepend(fragment);
		el("older").hidden = !before;
		pageEl.scrollTop = top + pageEl.scrollHeight - height;
	});
el("diff").onclick = () =>
	run(async () => {
		const workspaceId = el("workspace").value;
		const patches = await Promise.all(
			["staged", "unstaged"].map((category) =>
				api("diff", { workspaceId, category }),
			),
		);
		el("patch").replaceChildren(
			diffText(
				patches
					.map((p) => p.patch)
					.filter(Boolean)
					.join("\n") || "No tracked changes",
			),
		);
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
	el("launch-error").textContent = "";
	el("status").textContent = "";
	try {
		await action();
	} catch (e) {
		if (!(e instanceof Unauthorized)) report(e);
	} finally {
		busy = false;
	}
}
const requestKey = "paradev-access-request";
const pollMs = 2000;
const maxPollMs = 15000;
const accessText = {
	idle: "Ask the Paradev++ app on your computer to approve this device.",
	waiting: "Waiting for approval on your computer.",
	approved: "Approved. Opening the dashboard.",
	denied: "The request was denied.",
	expired: "The request expired before approval.",
};
const startLabel = {
	idle: "Request access",
	denied: "Request again",
	expired: "Request again",
	approved: "Open dashboard",
};
let phase = "idle";
let pollTimer;
let pollRun = 0;
let pollNow = () => {};
function setAccess(next, code = "") {
	launcher.close();
	sheet.close();
	navigationDrawer.close();
	phase = next;
	el("dashboard").hidden = true;
	el("access").hidden = false;
	el("request-state").textContent = accessText[next];
	el("request-code").textContent = code;
	el("request-code-box").hidden = next !== "waiting";
	el("request-warning").hidden = true;
	el("request-start").textContent = startLabel[next] ?? "";
	el("request-start").hidden = next === "waiting" || next === "approved";
	el("request-cancel").hidden = next !== "waiting";
}
function showAccess() {
	drafts.clear();
	document.querySelector(".image-view")?.close();
	selectDraft("");
	rows.clear();
	timeline = new Timeline();
	cancelAnimationFrame(paint);
	paint = null;
	el("transcript").replaceChildren();
	disconnect();
	reconnect = null;
	generation++;
	clearInterval(clock);
	clock = null;
	if (phase !== "waiting" || el("access").hidden) setAccess("idle");
}
function endRequest() {
	pollRun++;
	clearTimeout(pollTimer);
	pollNow = () => {};
	sessionStorage.removeItem(requestKey);
}
function storedRequest() {
	try {
		const request = JSON.parse(sessionStorage.getItem(requestKey) ?? "null");
		return typeof request?.ticket === "string" ? request : null;
	} catch {
		return null;
	}
}
async function accessCall(name, data) {
	const response = await fetch(`/${name}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(data),
	});
	let body = null;
	try {
		body = JSON.parse(await response.text());
	} catch {}
	return { ok: response.ok, status: response.status, body };
}
async function checkAccess(ticket) {
	try {
		const { ok, status, body } = await accessCall("check-access", { ticket });
		if (ok)
			return ["pending", "approved", "denied", "expired"].includes(body?.status)
				? body.status
				: "retry";
		return status === 408 || status === 429 || status >= 500
			? "retry"
			: "expired";
	} catch {
		return "retry";
	}
}
async function enterDashboard() {
	setAccess("approved");
	try {
		await load(
			sessionStorage.getItem("workspace"),
			sessionStorage.getItem("session"),
		);
	} catch (e) {
		if (e instanceof Unauthorized) return;
		report(e);
		el("request-start").hidden = false;
	}
}
function follow(request) {
	endRequest();
	sessionStorage.setItem(requestKey, JSON.stringify(request));
	const id = pollRun;
	let failures = 0;
	let checking = false;
	setAccess("waiting", request.code ?? "");
	const tick = async () => {
		if (checking) return;
		checking = true;
		const status = await checkAccess(request.ticket);
		checking = false;
		if (id !== pollRun) return;
		if (status === "retry" || status === "pending") {
			failures = status === "retry" ? failures + 1 : 0;
			el("request-warning").hidden = !failures;
			pollTimer = setTimeout(tick, Math.min(pollMs * 2 ** failures, maxPollMs));
			return;
		}
		endRequest();
		if (status === "approved") await enterDashboard();
		else setAccess(status);
	};
	pollNow = () => {
		clearTimeout(pollTimer);
		tick();
	};
	tick();
}
async function requestAccess() {
	let result;
	try {
		result = await accessCall("request-access", {});
	} catch {
		throw Error("Cannot reach the host. Check the connection and try again.");
	}
	if (result.status === 429)
		throw Error("Too many requests. Wait a moment and try again.");
	if (!result.ok || typeof result.body?.ticket !== "string")
		throw Error("The host could not start the request. Try again.");
	const { ticket, code, expiresAt } = result.body;
	follow({ ticket, code, expiresAt });
}
el("request-start").onclick = () =>
	phase === "approved" ? run(enterDashboard) : run(requestAccess);
el("request-cancel").onclick = () => {
	endRequest();
	setAccess("idle");
};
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
async function sessionAccount(workspaceId, source) {
	const bindings = await api("sessionAccounts", { workspaceId });
	return bindings.find(
		(b) => b.terminalId === (source.terminalId ?? source.launchTerminalId),
	)?.selection;
}
async function start(transfer) {
	const workspaceId = el("workspace").value;
	if (!workspaceId) throw Error("Open a workspace first.");
	const target = agents.find((a) => a.id === el("agent").value);
	if (!target) throw Error("Select an agent.");
	const accountSelection = el("account").value || undefined;
	const modelId = el("model").value || undefined;
	await operation(
		JSON.stringify([
			workspaceId,
			target.id,
			accountSelection,
			modelId,
			transfer ? el("session").value : "new",
		]),
		async ({ terminalId, commandId, transferId }) => {
			const input = {
				workspaceId,
				commandId,
				terminalId,
				harness: `${target.presetId}-acp`,
				agentConfigId: target.id,
				accountSelection,
				modelId,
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
						sourceAccountSelection: await sessionAccount(workspaceId, source),
						targetConfigId: target.id,
						targetAccountSelection: accountSelection,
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
			launcher.close();
			navigationDrawer.close();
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
el("workspace").onchange = () => {
	showWorkspaceName();
	choices().catch(report);
	run(() => list());
};
el("session").onchange = () => {
	el("delete-chat").disabled = !el("session").value;
	showChatAgent();
	run(history);
};
const composer = el("composer");
const drafts = new Map();
let draft;
let preparing = false;
const previews = el("previews");
function selectDraft(id) {
	draft = drafts.get(id) ?? { files: [], text: "", id };
	composer.message.value = draft.text;
	composer.message.disabled = !id;
	composer.attachment.disabled = !id || preparing || !!sending;
	showFiles();
}
function changedDraft() {
	draft.commandId = null;
	draft.text = composer.message.value;
	if (!draft.text && !draft.files.length) drafts.delete(draft.id);
	else drafts.set(draft.id, draft);
}
composer.message.oninput = changedDraft;
function showFiles() {
	for (const img of previews.querySelectorAll("img"))
		URL.revokeObjectURL(img.src);
	previews.replaceChildren(
		...draft.files.map((entry, index) => {
			const { file } = entry;
			const tile = node("div", { class: "preview", title: file.name });
			if (/^image\/(png|jpeg|webp|gif|avif)$/i.test(file.type)) {
				const img = node("img", {
					alt: file.name,
					src: URL.createObjectURL(file),
				});
				img.onerror = () => img.replaceWith(node("span", {}, file.name));
				const inspect = node(
					"button",
					{
						type: "button",
						class: "inspect",
						"aria-label": `Preview ${file.name}`,
						onclick: () => {
							const large = node("img", { src: img.src, alt: file.name });
							const modal = node(
								"dialog",
								{ class: "image-view" },
								large,
								node(
									"button",
									{ type: "button", onclick: () => modal.close() },
									"Close",
								),
							);
							modal.onclose = () => modal.remove();
							document.body.append(modal);
							modal.showModal();
						},
					},
					img,
				);
				tile.append(inspect);
			} else tile.append(node("span", {}, file.name));
			tile.append(
				node(
					"button",
					{
						type: "button",
						"aria-label": `Remove ${file.name}`,
						disabled: !!sending,
						onclick: () => {
							draft.files.splice(index, 1);
							changedDraft();
							showFiles();
						},
					},
					"×",
				),
			);
			if (entry.uploaded) tile.append(node("small", {}, "Uploaded"));
			return tile;
		}),
	);
}
async function addFiles(files) {
	if (!draft || !files.length || preparing || sending) return;
	const target = draft;
	try {
		validateFiles(target.files, files);
		preparing = true;
		composer.attachment.disabled = true;
		activity();
		const prepared = [];
		for (const file of files) prepared.push(await prepareFile(file));
		if (draft !== target) return;
		validateFiles(target.files, prepared);
		target.files.push(...prepared.map((file) => ({ file })));
		changedDraft();
		showFiles();
		el("status").textContent = "";
		if (watchEnd) goLatest();
	} catch (error) {
		report(error);
	} finally {
		preparing = false;
		composer.attachment.disabled = !!sending;
		activity();
	}
}
composer.attachment.onchange = (e) => {
	const files = Array.from(e.target.files);
	e.target.value = "";
	addFiles(files);
};
composer.message.onpaste = (e) => {
	const files = Array.from(e.clipboardData?.files ?? []);
	if (files.length) {
		e.preventDefault();
		addFiles(files);
	}
};
async function upload(file) {
	const encoded = await new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onerror = () => reject(reader.error);
		reader.onload = () => resolve(reader.result.split(",")[1]);
		reader.readAsDataURL(file);
	});
	return api("upload", {
		data: { kind: "base64", data: encoded },
		mediaType: file.type || "application/octet-stream",
		originalFilename: file.name,
	});
}
function lockComposer(locked) {
	composer.message.readOnly = locked;
	composer.attachment.disabled = locked;
	el("session").disabled = locked || !sessions.length;
	for (const button of previews.querySelectorAll("button"))
		button.disabled = locked;
	activity();
}
form("composer", async (data) => {
	if (preparing || sending || connection || !navigator.onLine) return;
	let sessionId = el("session").value;
	if (!sessionId) throw Error("Open a chat first.");
	const text = data.get("message").trim();
	const current = draft;
	if (!text && !current.files.length)
		throw Error("Enter a message or attach a file.");
	sending = "Sending…";
	lockComposer(true);
	try {
		const source = sessions.find((s) => s.sessionId === sessionId);
		if (source && !source.live) {
			if (!source.harnessSessionId)
				throw Error("No saved agent session to resume.");
			const accountSelection = await sessionAccount(
				el("workspace").value,
				source,
			);
			const resumed = await operation(
				`resume|${sessionId}`,
				({ commandId, terminalId }) =>
					api("start", {
						workspaceId: el("workspace").value,
						commandId,
						terminalId: source.launchTerminalId ?? terminalId,
						harness: source.harness,
						agentConfigId: source.agentConfigId ?? undefined,
						accountSelection,
						resume: {
							harnessSessionId: source.harnessSessionId,
							replacesSessionId: sessionId,
						},
						strictResume: true,
					}),
			);
			sessionId = resumed.sessionId;
			drafts.delete(current.id);
			current.id = sessionId;
			drafts.set(sessionId, current);
			await list(sessionId);
			lockComposer(true);
		}
		if (current !== draft || current.id !== el("session").value)
			throw Error("Chat changed. Please retry.");
		const view = timeline;
		current.commandId ??= uuid();
		const commandId = current.commandId;
		const row = node(
			"article",
			{ "data-kind": "user_message", class: "outgoing" },
			node(
				"pre",
				{},
				[text, ...current.files.map((e) => e.file.name)]
					.filter(Boolean)
					.join("\n"),
			),
		);
		echo = { row, id: commandId };
		el("transcript").append(row);
		goLatest();
		const content = text ? [{ type: "text", text }] : [];
		content.push(
			...(await uploadFiles(current.files, upload, (index) => {
				sending = `Uploading ${index + 1} of ${current.files.length}…`;
				activity();
			})),
		);
		if (view !== timeline || current !== draft)
			throw Error("Chat changed. Please retry.");
		sending = "Sending…";
		view.waiting = true;
		activity();
		const result = await api("send", {
			sessionId,
			commandId,
			clientId: commandId,
			content,
		});
		if (result?.queued) view.waiting = false;
		if (echo?.id === commandId) {
			row.classList.remove("outgoing");
			if (result?.itemId) {
				rows.set(result.itemId, row);
				echo = null;
			}
		}
		drafts.delete(sessionId);
		if (current === draft) {
			selectDraft(sessionId);
			if (watchEnd) goLatest();
		}
	} catch (error) {
		if (
			current.commandId &&
			Array.from(timeline.items.values()).some(
				(item) => item.clientId === current.commandId,
			)
		) {
			// The journal can confirm delivery even when the HTTP response is lost.
			drafts.delete(sessionId);
			if (current === draft) selectDraft(sessionId);
			return;
		}
		if (echo && echo.id === current.commandId) {
			echo.row.remove();
			echo = null;
		}
		timeline.waiting = false;
		if (current === draft) showFiles();
		throw error;
	} finally {
		sending = "";
		lockComposer(false);
	}
});
el("composer").message.onkeydown = (e) => {
	if (
		e.key === "Enter" &&
		!e.shiftKey &&
		!e.isComposing &&
		matchMedia("(pointer: fine)").matches
	) {
		e.preventDefault();
		el("composer").requestSubmit();
	}
};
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
					launcher.close();
					navigationDrawer.close();
				});
			choices.append(button);
		}
	});
function node(tag, props = {}, ...children) {
	const element = document.createElement(tag);
	for (const [key, value] of Object.entries(props)) {
		if (key === "class") element.className = value;
		else if (key.startsWith("on")) element[key] = value;
		else if (value === true) element.setAttribute(key, "");
		else if (value !== false && value != null) element.setAttribute(key, value);
	}
	element.append(...children.flat().filter((child) => child != null));
	return element;
}
const icons = {
	chat: "M4 5h16v12H9l-5 4z M8 9h8 M8 13h5",
	host: "M4 5h16v9H4z M8 19h8 M12 14v5",
	swap: "M7 7h11l-3-3M17 17H6l3 3",
	branch:
		"M6 8v8M17 8c0 5-11 0-11 8 M8 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M8 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M19 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
	trash: "M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5",
	plus: "M12 5v14M5 12h14",
	folder: "M3.5 6.5h6l2 2h9v10h-17z",
	back: "M15 5l-7 7 7 7",
};
function icon(name) {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("aria-hidden", "true");
	const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
	path.setAttribute("d", icons[name]);
	svg.append(path);
	return svg;
}
function showWorkspaceName() {
	const current = allWorkspaces.find((w) => w.id === el("workspace").value);
	el("workspace-name").textContent = current
		? current.projectName
			? `${current.projectName} · ${current.name}`
			: current.name
		: "Choose…";
	for (const trigger of document.querySelectorAll(".launch-chat"))
		trigger.disabled = !current;
	const groups = new Map();
	for (const w of allWorkspaces) {
		const key = w.projectId ?? "";
		if (!groups.has(key)) groups.set(key, []);
		groups.get(key).push(w);
	}
	el("workspace-list").replaceChildren(
		...Array.from(groups.values(), (group) =>
			node(
				"section",
				{ class: "workspace-group" },
				node("h3", {}, icon("folder"), group[0].projectName ?? "Sessions"),
				group.map((w) =>
					node(
						"button",
						{
							type: "button",
							"aria-current": w.id === current?.id ? "true" : null,
							onclick: () => run(() => openWorkspace(w.id)),
						},
						icon("branch"),
						node("span", {}, w.name),
					),
				),
			),
		),
	);
	el("delete-chat").disabled = !el("session").value;
}
const sheet = el("sheet");
let sheetError;
function openSheet(title, ...content) {
	sheetError = node("p", { class: "sheet-error", role: "alert" });
	el("sheet-body").replaceChildren(
		node(
			"header",
			{ class: "sheet-head" },
			node("h2", { id: "sheet-title" }, title),
			node(
				"button",
				{ type: "button", class: "ghost", onclick: () => sheet.close() },
				"Close",
			),
		),
		sheetError,
		...content.flat().filter((child) => child != null),
	);
	if (!sheet.open) sheet.showModal();
}
let sheetBusy = false;
async function sheetRun(action) {
	if (sheetBusy) return;
	sheetBusy = true;
	sheetError.textContent = "";
	sheet.classList.add("working");
	try {
		await action();
	} catch (e) {
		if (!(e instanceof Unauthorized)) sheetError.textContent = e.message;
	} finally {
		sheetBusy = false;
		sheet.classList.remove("working");
	}
}
const navigationDrawer = el("navigation-drawer");
const navigationButton = el("open-navigation");
const phoneLayout = matchMedia(
	"(width < 54rem), (orientation: landscape) and (max-height: 30rem) and (pointer: coarse)",
);
function placeNavigation() {
	const pane = el("workspace-pane");
	if (phoneLayout.matches) navigationDrawer.append(pane);
	else {
		navigationDrawer.close();
		el("dashboard").prepend(pane);
	}
}
function openNavigation() {
	if (navigationDrawer.open) return;
	navigationDrawer.showModal();
	navigationButton.setAttribute("aria-expanded", "true");
	el("close-navigation").focus();
}
navigationButton.onclick = openNavigation;
el("close-navigation").onclick = () => navigationDrawer.close();
navigationDrawer.onclose = () =>
	navigationButton.setAttribute("aria-expanded", String(navigationDrawer.open));
navigationDrawer.onclick = (event) => {
	if (event.target === navigationDrawer) navigationDrawer.close();
};
phoneLayout.addEventListener("change", placeNavigation);
placeNavigation();

async function openWorkspace(id) {
	sheet.close();
	navigationDrawer.close();
	await load(
		id,
		id === el("workspace").value ? el("session").value : undefined,
	);
}
function workspaceRow(workspace) {
	const current = workspace.id === el("workspace").value;
	return node(
		"li",
		{ class: current ? "row current" : "row" },
		node(
			"button",
			{
				type: "button",
				class: "row-main",
				onclick: () => run(() => openWorkspace(workspace.id)),
			},
			node("span", { class: "row-title" }, workspace.name),
			node(
				"span",
				{ class: "row-sub" },
				workspace.type === "local"
					? "Main checkout"
					: workspace.type === "session"
						? "Session"
						: (workspace.branch ?? "Worktree"),
			),
		),
		node(
			"button",
			{
				type: "button",
				class: "icon-button danger",
				title: "Delete",
				"aria-label": `Delete ${workspace.name}`,
				onclick: () => sheetRun(() => deleteWorkspace(workspace)),
			},
			icon("trash"),
		),
	);
}
async function showProjects() {
	const [projects, workspaces] = await Promise.all([
		api("projects"),
		api("workspaces"),
	]);
	allWorkspaces = workspaces;
	showWorkspaceName();
	const sessionsList = workspaces.filter((w) => !w.projectId);
	const groups = projects
		.slice()
		.sort((a, b) => a.name.localeCompare(b.name))
		.map((project) =>
			node(
				"section",
				{ class: "group" },
				node(
					"div",
					{ class: "group-head" },
					node(
						"div",
						{ class: "group-title" },
						node("strong", {}, project.name),
						node("span", { class: "row-sub" }, project.repoPath),
					),
					node(
						"button",
						{
							type: "button",
							class: "icon-button",
							title: "New workspace",
							"aria-label": `New workspace in ${project.name}`,
							onclick: () => showNewWorkspace(project),
						},
						icon("plus"),
					),
					node(
						"button",
						{
							type: "button",
							class: "icon-button danger",
							title: "Delete project",
							"aria-label": `Delete project ${project.name}`,
							onclick: () => sheetRun(() => showDeleteProject(project)),
						},
						icon("trash"),
					),
				),
				node(
					"ul",
					{ class: "rows" },
					workspaces
						.filter((w) => w.projectId === project.id)
						.map(workspaceRow),
				),
			),
		);
	openSheet(
		"Projects on this host",
		node(
			"div",
			{ class: "sheet-actions" },
			node(
				"button",
				{ type: "button", class: "primary", onclick: () => showNewProject() },
				"New project",
			),
			node(
				"button",
				{
					type: "button",
					class: "secondary",
					onclick: () => sheetRun(newSession),
				},
				"New session",
			),
		),
		node(
			"section",
			{ class: "group" },
			node(
				"div",
				{ class: "group-head" },
				node(
					"div",
					{ class: "group-title" },
					node("strong", {}, "Sessions"),
					node("span", { class: "row-sub" }, "Chats without a project"),
				),
			),
			sessionsList.length
				? node("ul", { class: "rows" }, sessionsList.map(workspaceRow))
				: node("p", { class: "hint" }, "No sessions yet."),
		),
		groups.length
			? groups
			: node("p", { class: "hint" }, "No projects yet. Create one above."),
	);
}
el("workspace-button").onclick = () => run(showProjects);
async function newSession() {
	const created = await api("newSession", { id: uuid() });
	await openWorkspace(created.workspace.id);
}
async function deleteWorkspace(workspace) {
	const info = await api("inspectWorkspace", { workspaceId: workspace.id });
	const warnings = [
		info.hasChanges && "it has changes that are not committed",
		info.hasUnpushedCommits && "it has commits that are not pushed",
	].filter(Boolean);
	const what =
		workspace.type === "local" || info.sharesProjectCheckout
			? "It is removed from the list. The project folder stays."
			: workspace.type === "session"
				? "Its folder on the host is deleted."
				: "Its worktree folder and local branch on the host are deleted.";
	if (
		!confirm(
			`Delete "${workspace.name}"? ${what}${
				warnings.length ? `\n\nWarning: ${warnings.join(" and ")}.` : ""
			}`,
		)
	)
		return;
	await api("deleteWorkspace", {
		workspaceId: workspace.id,
		deleteBranch: true,
		force: warnings.length > 0,
	});
	if (workspace.id === el("workspace").value) {
		sessionStorage.removeItem("workspace");
		await load();
	}
	await showProjects();
}
const folderRefusals = {
	"system-folder": "it is a system or home folder",
	"contains-app-data": "it contains the host data",
	"shared-with-project": "another project uses it",
	"not-a-repository": "it is not a Git repository",
	missing: "it is already missing",
	"not-absolute": "the path is not absolute",
};
async function showDeleteProject(project) {
	const info = await api("inspectProject", { projectId: project.id });
	const canDelete = !info.folderRefusal;
	const checkbox = node("input", {
		type: "checkbox",
		checked: canDelete,
		disabled: !canDelete,
	});
	const warnings = [
		info.hasChanges && "There are changes that are not committed.",
		info.hasUnpushedCommits && "There are commits that are not pushed.",
	].filter(Boolean);
	openSheet(
		`Delete ${project.name}`,
		node(
			"p",
			{ class: "lead" },
			`The project and its ${info.worktreeCount} worktree${
				info.worktreeCount === 1 ? "" : "s"
			} are removed from this host.`,
		),
		node(
			"label",
			{ class: "check" },
			checkbox,
			node(
				"span",
				{},
				"Also delete the folder ",
				node("code", {}, info.repoPath),
				canDelete
					? ""
					: ` (not possible: ${folderRefusals[info.folderRefusal]})`,
			),
		),
		warnings.length
			? node(
					"p",
					{ class: "warning" },
					warnings.join(" "),
					" They will be lost.",
				)
			: null,
		node(
			"div",
			{ class: "sheet-actions" },
			node(
				"button",
				{
					type: "button",
					class: "danger-button",
					onclick: () =>
						sheetRun(async () => {
							await api("deleteProject", {
								projectId: project.id,
								deleteFolder: checkbox.checked,
								force: warnings.length > 0,
							});
							const current = allWorkspaces.find(
								(w) => w.id === el("workspace").value,
							);
							if (current?.projectId === project.id) {
								sessionStorage.removeItem("workspace");
								await load();
							}
							await showProjects();
						}),
				},
				"Delete project",
			),
			node(
				"button",
				{ type: "button", class: "ghost", onclick: () => run(showProjects) },
				"Cancel",
			),
		),
	);
}
function showNewWorkspace(project) {
	const name = node("input", {
		name: "name",
		placeholder: "Optional",
		autocapitalize: "off",
		spellcheck: "false",
	});
	const checkout = node(
		"select",
		{},
		new Option("New branch in its own worktree", "worktree"),
		new Option("Main checkout of the project", "local"),
	);
	openSheet(
		`New workspace in ${project.name}`,
		node(
			"div",
			{ class: "stack" },
			node(
				"label",
				{ class: "field" },
				node("span", { class: "caption" }, "Name and branch"),
				name,
			),
			node(
				"label",
				{ class: "field" },
				node("span", { class: "caption" }, "Where"),
				checkout,
			),
			node(
				"div",
				{ class: "sheet-actions" },
				node(
					"button",
					{
						type: "button",
						class: "primary",
						onclick: () =>
							sheetRun(async () => {
								const typed = name.value.trim();
								if (checkout.value === "local") {
									const existing = allWorkspaces.find(
										(w) => w.projectId === project.id && w.type === "local",
									);
									if (existing) return openWorkspace(existing.id);
								}
								const created = await api("openWorkspace", {
									projectId: project.id,
									checkout: checkout.value,
									...(typed && checkout.value === "worktree"
										? { name: typed, branch: typed }
										: {}),
								});
								const id =
									created?.workspace?.id ??
									(await api("workspaces")).find(
										(w) => w.projectId === project.id,
									)?.id;
								await openWorkspace(id);
							}),
					},
					"Create workspace",
				),
				node(
					"button",
					{ type: "button", class: "ghost", onclick: () => run(showProjects) },
					"Back",
				),
			),
		),
	);
}
async function pickFolder(title, start, onPick) {
	let current = start;
	const render = async () => {
		const listing = await api("browse", { path: current }).catch((error) => {
			if (!current) throw error;
			current = undefined;
			return api("browse", {});
		});
		current = listing.path;
		openSheet(
			title,
			node(
				"div",
				{ class: "crumb" },
				node(
					"button",
					{
						type: "button",
						class: "icon-button",
						disabled: !listing.parentPath,
						"aria-label": "Parent folder",
						onclick: () =>
							sheetRun(async () => {
								current = listing.parentPath;
								await render();
							}),
					},
					icon("back"),
				),
				node("code", {}, listing.path),
			),
			node(
				"ul",
				{ class: "rows folders" },
				listing.entries
					.filter((entry) => entry.isDirectory)
					.map((entry) =>
						node(
							"li",
							{ class: "row" },
							node(
								"button",
								{
									type: "button",
									class: "row-main",
									onclick: () =>
										sheetRun(async () => {
											current = `${listing.path.replace(/\/$/, "")}/${entry.name}`;
											await render();
										}),
								},
								node(
									"span",
									{ class: "row-title" },
									icon("folder"),
									entry.name,
								),
							),
						),
					),
			),
			node(
				"div",
				{ class: "sheet-actions sticky" },
				node(
					"button",
					{ type: "button", class: "primary", onclick: () => onPick(current) },
					"Use this folder",
				),
				node(
					"button",
					{
						type: "button",
						class: "secondary",
						onclick: () =>
							sheetRun(async () => {
								const name = prompt("Name of the new folder")?.trim();
								if (!name) return;
								if (/[/\\]/.test(name) || name === "." || name === "..")
									throw Error("Enter a folder name without slashes.");
								const created = await api("ensureFolder", {
									path: `${current.replace(/\/$/, "")}/${name}`,
								});
								current = created.path;
								await render();
							}),
					},
					"New folder",
				),
				node(
					"button",
					{ type: "button", class: "ghost", onclick: () => showNewProject() },
					"Back",
				),
			),
		);
	};
	await sheetRun(render);
}
const projectDraft = { mode: "folder", parentDir: "", url: "", name: "" };
function repoName(url) {
	return (
		url
			.trim()
			.replace(/\.git$/, "")
			.split(/[/:]/)
			.filter(Boolean)
			.at(-1) ?? ""
	);
}
async function createProject(mode, name) {
	const project = await api("createProject", { name, mode });
	const workspaces = await api("workspaces");
	let workspace = workspaces.find(
		(w) => w.projectId === project.projectId && w.type === "local",
	);
	if (!workspace) {
		const created = await api("openWorkspace", {
			projectId: project.projectId,
			checkout: "local",
		});
		workspace =
			created?.workspace ??
			(await api("workspaces")).find((w) => w.projectId === project.projectId);
	}
	await openWorkspace(workspace?.id);
}
async function showNewProject(mode = projectDraft.mode) {
	projectDraft.mode = mode;
	if (!projectDraft.parentDir) {
		const home = await api("browse", {}).catch(() => null);
		projectDraft.parentDir = home ? `${home.homePath}/projects` : "";
	}
	const tabs = node(
		"div",
		{ class: "tabs", role: "tablist" },
		[
			["folder", "Open folder"],
			["clone", "Clone"],
			["empty", "Empty"],
		].map(([value, label]) =>
			node(
				"button",
				{
					type: "button",
					role: "tab",
					"aria-selected": String(value === mode),
					class: value === mode ? "tab active" : "tab",
					onclick: () => sheetRun(() => showNewProject(value)),
				},
				label,
			),
		),
	);
	const parentField = () =>
		node(
			"div",
			{ class: "field" },
			node("span", { class: "caption" }, "Parent folder on the host"),
			node(
				"button",
				{
					type: "button",
					class: "secondary path-button",
					onclick: () =>
						pickFolder(
							"Choose the parent folder",
							projectDraft.parentDir,
							(path) => {
								projectDraft.parentDir = path;
								sheetRun(() => showNewProject());
							},
						),
				},
				icon("folder"),
				node("code", {}, projectDraft.parentDir || "Choose…"),
			),
		);
	let body;
	if (mode === "folder") {
		body = node(
			"div",
			{ class: "stack" },
			node(
				"p",
				{ class: "lead" },
				"Pick a folder on the host. A folder that is not a Git repository is initialized.",
			),
			node(
				"button",
				{
					type: "button",
					class: "primary",
					onclick: () =>
						pickFolder(
							"Choose the project folder",
							projectDraft.parentDir,
							(path) =>
								sheetRun(() =>
									createProject(
										{ kind: "importLocal", repoPath: path, initIfNeeded: true },
										path.split("/").filter(Boolean).at(-1),
									),
								),
						),
				},
				"Browse folders",
			),
		);
	} else if (mode === "clone") {
		const url = node("input", {
			value: projectDraft.url,
			placeholder: "https://github.com/owner/repository.git",
			autocapitalize: "off",
			autocorrect: "off",
			spellcheck: "false",
			list: "repo-suggestions",
			oninput: (e) => {
				projectDraft.url = e.target.value;
			},
		});
		const suggestions = node("datalist", { id: "repo-suggestions" });
		api("repos")
			.then((repos) => {
				for (const repo of repos ?? [])
					suggestions.append(
						new Option(
							repo.fullName ?? repo.name ?? "",
							repo.cloneUrl ?? repo.url ?? "",
						),
					);
			})
			.catch(() => {});
		body = node(
			"div",
			{ class: "stack" },
			node(
				"label",
				{ class: "field" },
				node("span", { class: "caption" }, "Repository URL"),
				url,
				suggestions,
			),
			parentField(),
			node(
				"button",
				{
					type: "button",
					class: "primary",
					onclick: () =>
						sheetRun(async () => {
							const value = url.value.trim();
							if (!value) throw Error("Enter a repository URL.");
							if (!projectDraft.parentDir)
								throw Error("Choose a parent folder.");
							await api("ensureFolder", { path: projectDraft.parentDir });
							await createProject(
								{
									kind: "clone",
									parentDir: projectDraft.parentDir,
									url: value,
								},
								repoName(value),
							);
							projectDraft.url = "";
						}),
				},
				"Clone repository",
			),
		);
	} else {
		const name = node("input", {
			value: projectDraft.name,
			placeholder: "my-project",
			autocapitalize: "off",
			spellcheck: "false",
			oninput: (e) => {
				projectDraft.name = e.target.value;
			},
		});
		body = node(
			"div",
			{ class: "stack" },
			node(
				"label",
				{ class: "field" },
				node("span", { class: "caption" }, "Project name"),
				name,
			),
			parentField(),
			node(
				"button",
				{
					type: "button",
					class: "primary",
					onclick: () =>
						sheetRun(async () => {
							const value = name.value.trim();
							if (!value) throw Error("Enter a project name.");
							if (!projectDraft.parentDir)
								throw Error("Choose a parent folder.");
							await api("ensureFolder", { path: projectDraft.parentDir });
							await createProject(
								{ kind: "empty", parentDir: projectDraft.parentDir },
								value,
							);
							projectDraft.name = "";
						}),
				},
				"Create project",
			),
		);
	}
	openSheet(
		"New project",
		tabs,
		body,
		node(
			"button",
			{ type: "button", class: "ghost", onclick: () => run(showProjects) },
			"Back to projects",
		),
	);
}
el("delete-chat").onclick = () =>
	run(async () => {
		const sessionId = el("session").value;
		const chat = sessions.find((s) => s.sessionId === sessionId);
		if (!chat) return;
		if (
			!confirm(
				`Delete the chat "${chat.title ?? chat.harness}" and its history on the host?`,
			)
		)
			return;
		await api("deleteChat", { sessionId });
		drafts.delete(sessionId);
		await list();
	});
document.addEventListener("visibilitychange", () => {
	if (document.hidden) return;
	if (!el("dashboard").hidden) {
		if (stream?.readyState === WebSocket.OPEN) {
			const current = generation;
			api("chats", { workspaceId: el("workspace").value })
				.then((latest) => {
					if (current !== generation) return;
					if (latest.some((s) => s.sessionId === el("session").value)) {
						sessions = latest;
						showChatAgent();
					} else run(() => list());
				})
				.catch((error) => {
					if (!(error instanceof Unauthorized) && current === generation)
						reconnect?.();
				});
			return;
		}
		if (reconnect) reconnect();
		else run(() => load(el("workspace").value, el("session").value));
	} else if (phase === "waiting" && !el("access").hidden) pollNow();
	else if (el("access").hidden) run(restore);
});
window.addEventListener("offline", () => {
	disconnect();
	activity();
});
window.addEventListener("online", () => {
	if (!el("dashboard").hidden) {
		if (reconnect) reconnect();
		else run(restore);
		return;
	}
	if (phase === "waiting" && !el("access").hidden) pollNow();
	else if (el("access").hidden && el("dashboard").hidden) run(restore);
});
const restore = () =>
	load(sessionStorage.getItem("workspace"), sessionStorage.getItem("session"));
await run(restore);
const resumed = storedRequest();
if (resumed && !el("access").hidden) follow(resumed);
