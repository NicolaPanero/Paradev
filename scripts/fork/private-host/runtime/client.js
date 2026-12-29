import {
	patchView,
	planView,
	questionForm,
	toolDetails,
} from "./interaction.js";
import { formattedReply, updateReply } from "./message.js";
import {
	singleRequestLimit,
	Timeline,
	uploadFiles,
	uploadInPieces,
	uploadType,
	validateFiles,
} from "./mobile.js";
import { navigation } from "./navigation.js";
import { chatRecovery } from "./recovery.js";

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
		input.disabled = select.disabled || option.disabled;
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
	drawer.update(allWorkspaces, sessions);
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
let firstFiles = [];
const firstPicker = el("composer").querySelector(".attach").cloneNode(true);
const firstInput = firstPicker.querySelector("input");
firstInput.name = "first-attachment";
el("first-message").closest(".composer-row").prepend(firstPicker);
launcher.onclose = () => {
	if (launcher.open) return;
	firstFiles = [];
	firstTray.render();
};
launcher.oncancel = (event) => {
	if (launcher.inert) event.preventDefault();
};
function showLaunchMode() {
	const switching = launcher.dataset.mode === "switch";
	const current = switching && chatAgent();
	const target = agents.find((a) => a.id === el("agent").value);
	el("launch-title").textContent = switching
		? "Continue this chat"
		: "New chat";
	el("agent-legend").textContent = switching ? "Continue with" : "Agent";
	const send = firstFiles.length || el("first-message").value.trim();
	el("transfer").textContent = send
		? "Continue and send"
		: `Continue with ${target?.label ?? "agent"}`;
	el("new").textContent = send
		? "Start and send"
		: `Start chat with ${target?.label ?? "agent"}`;
	if (current) {
		const note = el("switch-wait");
		note.hidden = canTransfer(current.chat) && !!target;
		note.textContent = !target
			? "No other compatible agent is configured."
			: !current.chat.harnessSessionId && !timeline.running
				? "Send a message before switching agents."
				: "Continue when the agent has finished and the queue is empty.";
	}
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
	}
	const previous = el("agent").value;
	select(
		"agent",
		agents
			.filter(
				(agent) =>
					["claude", "codex"].includes(agent.presetId) &&
					agent.presetId !== current?.preset,
			)
			.map((agent) => [agent.id, agent.label]),
		previous,
	);
	renderLaunchOptions("agent");
	if (previous !== el("agent").value) choices().catch(report);
	el("first-message").value = "";
	firstFiles = [];
	firstTray.render();
	showLaunchMode();
	launcher.showModal();
}
for (const trigger of document.querySelectorAll(".launch-chat"))
	trigger.onclick = () => openLauncher("new");
el("switch-agent").onclick = () => openLauncher("switch");
el("close-launch").onclick = () => launcher.close();
async function workspaceChats(workspaceId, preferred, exact = false) {
	if (!workspaceId) return [];
	const entries = await api("chats", { workspaceId, limit: 200 });
	if (preferred && !entries.some((entry) => entry.sessionId === preferred)) {
		const { session, live } = await api("chat", { sessionId: preferred });
		if (session?.scopeId === workspaceId) entries.push({ ...session, live });
		else if (exact) throw Error("This chat is no longer available.");
	}
	return entries;
}
async function fetchWorkspaces() {
	const entries = await api("workspaces");
	return entries.map((workspace) => ({
		...workspace,
		name: workspace.name || workspace.branch || "Workspace",
	}));
}
async function load(preferredWorkspace, preferredSession, exact = false) {
	const [workspaces, configs] = await Promise.all([
		fetchWorkspaces(),
		api("agents"),
	]);
	const target = workspaces.find((w) => w.id === preferredWorkspace);
	if (exact && !target)
		throw Error("Workspace unavailable. Refresh the project list.");
	const workspaceId = (target ?? workspaces[0])?.id;
	const preferred = preferredSession ?? lastChats.get(workspaceId);
	const entries = await workspaceChats(
		workspaceId,
		preferred,
		exact && !!preferredSession,
	);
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
	el("chat-scroll").before(el("status"));
	el("dashboard").hidden = false;
	if (!workspaces.length && phoneLayout.matches) openNavigation();

	choices().catch(report);
	await displayChats(entries, preferred);
	drawer.refresh();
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
function canTransfer(chat) {
	return (
		(chat.status === "idle" ||
			(!chat.live &&
				["not_loaded", "offline", "dead"].includes(chat.status))) &&
		chat.harnessSessionId &&
		(chat.terminalId ?? chat.launchTerminalId) &&
		!chat.queuedCount &&
		!timeline.running &&
		!timeline.waiting &&
		!timeline.approvals.size
	);
}
function launchPending(pending) {
	const current = chatAgent();
	el("new").disabled = pending || !el("agent").value;
	el("discover").disabled = pending || !el("agent").value;
	el("transfer").disabled =
		pending || !el("agent").value || !current || !canTransfer(current.chat);
}
async function choices() {
	el("native-sessions").replaceChildren();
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
	el("native-sessions").replaceChildren();
	rememberChoice("account");
	models(++choiceRun, el("agent").value, el("model").value).catch(report);
};
el("model").onchange = () => rememberChoice("model");
async function list(preferred, exact = false) {
	const workspaceId = el("workspace").value;
	const entries = await workspaceChats(workspaceId, preferred, exact);
	if (workspaceId !== el("workspace").value) return;
	await displayChats(entries, preferred);
	drawer.refresh();
}
async function displayChats(entries, preferred) {
	sessions = entries;
	select(
		"session",
		sessions.map((s) => [s.sessionId, s.title ?? s.harness]),
		preferred,
	);
	if (!sessions.length) select("session", [["", "No chats yet"]], "");
	el("session").disabled = !sessions.length;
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
	el("review-input").hidden = !timeline.approvals.size;
	const showFollowUp = timeline.running && !timeline.approvals.size;
	if (el("follow-up").hidden === showFollowUp) {
		el("follow-up").hidden = !showFollowUp;
		setFollowUp(timeline.running && queueFollowUp);
	}
	el("stop").hidden = !timeline.running;
	el("stop").disabled = !online || !!stopping;
	el("composer").querySelector(".send").disabled =
		!!sending || !online || !el("session").value;
	elapsed();
	if (timeline.running && !clock) clock = setInterval(elapsed, 1000);
	if (!timeline.running && clock) {
		clearInterval(clock);
		clock = null;
	}
	showRecovery();
}
el("review-input").onclick = () =>
	rows
		.get(timeline.approvals.values().next().value)
		?.scrollIntoView({ block: "center" });
let queueFollowUp = false;
function setFollowUp(queue) {
	queueFollowUp = queue;
	const button = el("follow-up");
	button.textContent = queue ? "Queue" : "Steer";
	button.setAttribute("aria-pressed", String(queue));
	button.title = queue
		? "Send after this turn. Tap to steer instead."
		: "Guide this turn if available. Tap to queue instead.";
	composer.message.placeholder = !timeline.running
		? "Message the agent…"
		: queue
			? "Send after this turn…"
			: "Guide this turn…";
}
el("follow-up").onclick = () => setFollowUp(!queueFollowUp);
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
	setFollowUp(false);
	rows.clear();
	before = null;
	stopping = "";
	echo = null;
	el("transcript").replaceChildren();
	const sessionId = el("session").value;
	el("older").hidden = true;
	if (sessionId) lastChats.set(el("workspace").value, sessionId);
	else lastChats.delete(el("workspace").value);
	selectDraft(sessionId);
	sessionStorage.setItem("workspace", el("workspace").value);
	sessionStorage.setItem("session", sessionId);
	connection = sessionId ? "Loading chat…" : "Choose a chat";
	composer.hidden = !sessionId;
	showWelcome();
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
			const retry = node(
				"button",
				{ type: "button", class: "secondary", onclick: () => run(history) },
				"Retry loading chat",
			);
			el("welcome").replaceChildren(retry);
			el("welcome").hidden = false;
		}
		throw error;
	}
	for (const envelope of page.envelopes) timeline.apply(envelope);
	before = page.nextBefore;
	watchEnd = true;
	connection = "Connecting…";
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
			if (envelope.event?.session) {
				const currentChat = chatAgent()?.chat;
				if (currentChat) currentChat.updatedAt = Date.now();
			}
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
	CONFLICT: "The limit or the accounts changed. Try again.",
	native_pair_unavailable:
		"These agents cannot share a native transcript. Choose another agent.",
	source_unavailable:
		"The original conversation is unavailable on this host. Check the source account.",
	native_transfer_failed:
		"The host could not convert this chat. The original conversation is still available.",
	account_selection_unavailable:
		"This agent has no account on the host. In the Mac app, choose Manage agent accounts in the private host settings, then Add account, and run the sign-in command in a terminal of a workspace on this host.",
};
function report(e) {
	const status = launcher.open
		? el("launch-error")
		: sheet.open
			? sheetError
			: navigationDrawer.open
				? el("nav-state")
				: el("status");
	status.textContent = hostMessages[e.message] ?? e.message;
}
function render(sessionId) {
	el("older").hidden = !before;
	const agent = chatAgent();
	if (
		agent &&
		timeline.session &&
		agent.chat.live &&
		agent.chat.lastState !== timeline.session
	) {
		const state = timeline.session;
		agent.chat.lastState = state;
		agent.chat.queuedCount = Array.from(timeline.items.values()).filter(
			(item) => item.queued && !item.discarded,
		).length;
		agent.chat.status = state.status;
		agent.chat.harnessSessionId =
			state.harnessSessionId ?? agent.chat.harnessSessionId;
		if (state.title) {
			agent.chat.title = state.title;
			el("session").selectedOptions[0].text = state.title;
		}
		showChatAgent();
		showSuggestions();
	}
	if (launcher.open && launcher.dataset.mode === "switch" && !launcher.inert)
		showLaunchMode();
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
		const reply = existing?.querySelector(":scope > .reply");
		if (
			reply &&
			item.kind === "agent_message" &&
			!item.discarded &&
			!item.removed &&
			!item.attachments?.length &&
			!existing.querySelector(".chat-image") &&
			item.text?.length <= 100000
		) {
			updateReply(reply, item.text, timeline.writing === id);
			continue;
		}
		const row = messageRow(item, sessionId);
		if (!row) {
			existing?.remove();
			rows.delete(id);
			continue;
		}
		if (existing) existing.replaceWith(row);
		else el("transcript").append(row);
		rows.set(id, row);
	}
	timeline.dirty.clear();
	if (rows.size || echo) el("welcome").hidden = true;
	else showWelcome();
	activity();
	if (watchEnd) goLatest();
}
function inspectImage(url, name) {
	const modal = node(
		"dialog",
		{ class: "image-view", "aria-label": name },
		node("img", { src: url, alt: name }),
		node("button", { type: "button", onclick: () => modal.close() }, "Close"),
	);
	modal.onclick = (event) => {
		if (event.target === modal) modal.close();
	};
	modal.onclose = () => modal.remove();
	document.body.append(modal);
	modal.showModal();
}
function showUserContent(row, content) {
	const gallery = node("div", { class: "sent-photos" });
	const lines = [];
	for (const part of content) {
		if (
			part.type !== "attachment" ||
			!part.attachmentId ||
			!/^image\/(png|jpeg|webp|gif|avif)$/i.test(part.mimeType)
		) {
			lines.push(part.text ?? part.name ?? "");
			continue;
		}
		const url = `/attachment-image/${encodeURIComponent(part.attachmentId)}`;
		const img = node("img", {
			alt: part.name,
			loading: "lazy",
			decoding: "async",
		});
		const tile = node(
			"button",
			{
				type: "button",
				"aria-label": `Preview ${part.name}`,
				onclick: () => inspectImage(url, part.name),
			},
			img,
		);
		img.onerror = () => tile.replaceWith(node("span", {}, part.name));
		img.src = url;
		gallery.append(tile);
	}
	if (gallery.childElementCount) row.append(gallery);
	if (lines.length) row.append(node("pre", {}, lines.join("\n")));
}
function messageRow(item, sessionId) {
	if (item.discarded || item.removed) return;
	if (item.kind === "plan")
		return node("article", { "data-kind": "plan" }, planView(item, node));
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
	body.textContent = timeline.stoppedByLimit(item)
		? "Stopped by the usage limit"
		: Object.hasOwn(hostMessages, text.trim())
			? hostMessages[text.trim()]
			: text;
	if (item.kind === "tool_call") {
		const details = node(
			"details",
			{},
			node("summary", { "data-state": item.status }, item.title ?? "Tool"),
			item.content?.length ? toolDetails(item.content, node) : body,
		);
		details.open = rows.get(item.id)?.querySelector("details")?.open ?? false;
		details.dataset.state = item.status;
		row.append(details);
	} else if (item.kind === "agent_message" && text && text.length <= 100000) {
		row.append(
			title,
			formattedReply(body.textContent, timeline.writing === item.id),
		);
	} else if (item.kind === "user_message" && item.content?.length) {
		row.append(title);
		showUserContent(row, item.content);
	} else row.append(title, body);
	if (item.queued) {
		row.append(node("small", {}, "Queued"));
		if (timeline.session?.queueControls) {
			for (const [action, label] of [
				["steerQueued", "Steer now"],
				["removeQueued", "Remove"],
			]) {
				row.append(
					node(
						"button",
						{
							type: "button",
							class: "ghost small",
							onclick: () =>
								run(() =>
									api(action, {
										sessionId,
										itemId: item.id,
										commandId: uuid(),
									}),
								),
						},
						label,
					),
				);
			}
		}
	}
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
		const respond = (decision) =>
			run(async () => {
				row.inert = true;
				try {
					await api("respond", {
						sessionId,
						commandId: uuid(),
						approvalId: item.id,
						decision,
					});
				} catch (error) {
					row.inert = false;
					throw error;
				}
			});
		if (item.detail?.length) row.append(...toolDetails(item.detail, node));
		if (item.form || item.questions?.length) {
			row.append(questionForm(item, node, respond));
			return row;
		}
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
			button.onclick = () => respond(decision);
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
let suggestionTimer;
let suggestionId = 0;
function showSuggestions() {
	const box = el("commands");
	const input = composer.message;
	const id = ++suggestionId;
	clearTimeout(suggestionTimer);
	box.replaceChildren();
	box.hidden = true;
	if (!draft?.id || sending || input.selectionStart !== input.selectionEnd)
		return;
	const end = input.selectionStart;
	const prefix = input.value.slice(0, end);
	const slash = /^\/([^\s]*)$/.exec(prefix);
	const mention = /(?:^|\s)@([^\s@]{1,160})$/.exec(prefix);
	if (!slash && !mention) return;
	const add = (token, label, value, description) => {
		box.hidden = false;
		box.append(
			node(
				"button",
				{
					type: "button",
					onclick: () => {
						if (id !== suggestionId) return;
						input.setRangeText(`${value} `, end - token.length, end, "end");
						changedDraft();
						input.focus();
					},
				},
				node("b", {}, label),
				description ?? "",
			),
		);
	};
	if (slash) {
		const commands = (timeline.session?.availableCommands ?? [])
			.filter((entry) =>
				entry.name.toLowerCase().startsWith(slash[1].toLowerCase()),
			)
			.slice(0, 8);
		for (const command of commands) {
			const name = `/${command.name}`;
			add(slash[0], name, name, command.description || command.hint);
		}
		return;
	}
	const workspaceId = el("workspace").value;
	const query = mention[1];
	suggestionTimer = setTimeout(async () => {
		try {
			const search = async (key) =>
				(
					await api("files", {
						workspaceId: key,
						query,
						includeHidden: false,
						limit: 8,
					})
				).matches;
			const searchExtras = async () => {
				if (!currentWorkspace()?.projectId) return [];
				const folders = await api("workspaceFolders", { workspaceId });
				const groups = [];
				const available = folders.filter((folder) => folder.exists);
				for (let i = 0; i < available.length; i += 4) {
					if (
						id !== suggestionId ||
						groups.filter((group) => group.length).length >= 8
					)
						break;
					const batch = await Promise.all(
						available.slice(i, i + 4).map(async (folder) => {
							const matches = await search(folder.workspaceKey).catch(() => []);
							return matches.map((file) => ({
								name: file.name,
								path: `${folder.path}/${file.relativePath}`,
							}));
						}),
					);
					groups.push(...batch);
				}
				return groups;
			};
			const [main, extras] = await Promise.all([
				search(workspaceId),
				searchExtras().catch(() => []),
			]);
			const results = [
				main.map((file) => ({ name: file.name, path: file.relativePath })),
				...extras,
			];
			if (id !== suggestionId || workspaceId !== el("workspace").value) return;
			const ordered = Array.from({ length: 8 }, (_, index) =>
				results.map((group) => group[index]),
			)
				.flat()
				.filter(Boolean)
				.slice(0, 8);
			for (const file of ordered)
				add(
					`@${query}`,
					file.name,
					file.path,
					file.path === file.name ? "" : file.path,
				);
		} catch (error) {
			if (id === suggestionId && !(error instanceof Unauthorized))
				report(error);
		}
	}, 180);
}
async function reviewDiff() {
	const workspace = currentWorkspace();
	if (!workspace) return;
	const workspaceId = workspace.id;
	const folders = workspace.projectId
		? await api("workspaceFolders", { workspaceId })
		: [];
	const repos = [
		{
			workspaceKey: workspaceId,
			name: workspace.name,
			branch: workspace.branch,
		},
		...folders.filter((folder) => folder.isGitRepo && folder.exists),
	];
	const show = async (repo) => {
		const status = await api("gitStatus", { workspaceId: repo.workspaceKey });
		if (!sheet.open || workspaceId !== el("workspace").value) return;
		const selector = node(
			"select",
			{ "aria-label": "Repository" },
			...repos.map(
				(item) =>
					new Option(
						[item.name, item.branch].filter(Boolean).join(" · "),
						item.workspaceKey,
					),
			),
		);
		selector.value = repo.workspaceKey;
		selector.onchange = () => {
			const next = repos[selector.selectedIndex];
			selector.value = repo.workspaceKey;
			sheetRun(() => show(next));
		};
		openSheet(
			"Changes",
			repos.length > 1
				? selector
				: node("p", { class: "hint" }, el("workspace-name").textContent),
			patchView(status, node, (input) =>
				api("diff", { workspaceId: repo.workspaceKey, ...input }),
			),
		);
	};
	await show(repos[0]);
}
function action(label, onclick, style = "secondary") {
	return node("button", { type: "button", class: style, onclick }, label);
}
function optionsField(label, options, value, onChange) {
	const select = node(
		"select",
		{},
		new Option("Choose…", ""),
		...options.map((entry) => new Option(entry.label, entry.id)),
	);
	select.options[0].disabled = true;
	select.value = value ?? "";
	select.onchange = () =>
		sheetRun(async () => {
			try {
				await onChange(select.value);
				sheet.close();
			} catch (error) {
				select.value = value ?? "";
				throw error;
			}
		});
	return node(
		"label",
		{ class: "field" },
		node("span", { class: "caption" }, label),
		select,
	);
}
el("chat-actions").onclick = () => {
	const workspace = currentWorkspace();
	const sessionId = el("session").value;
	const settings = [];
	const state = timeline.session;
	if (state && chatAgent()?.chat.live && state.status !== "dead") {
		const change = (key, data) =>
			api(key, { sessionId, commandId: uuid(), ...data });
		if (state.availableModes?.length)
			settings.push(
				optionsField(
					"Permission mode",
					state.availableModes,
					state.modeId,
					(modeId) => change("mode", { modeId }),
				),
			);
		for (const option of state.configOptions ?? []) {
			if (
				!option.options?.length ||
				(option.category === "mode" && state.availableModes?.length)
			)
				continue;
			settings.push(
				optionsField(
					option.label,
					option.options,
					option.currentValue,
					(value) =>
						change("config", { configId: option.id, value, confirm: true }),
				),
			);
		}
		if (state.queuePaused)
			settings.push(
				action("Resume queue", () =>
					sheetRun(async () => {
						await change("resumeQueue", {});
						sheet.close();
					}),
				),
			);
		if (state.contextUsage) {
			const { used, size } = state.contextUsage;
			settings.push(
				node(
					"small",
					{ class: "hint" },
					`Context used · ${Math.round((used / size) * 100)}%`,
				),
			);
		}
	}
	openSheet(
		"Chat and workspace",
		node(
			"div",
			{ class: "stack" },
			node(
				"p",
				{ class: "hint" },
				[el("workspace-name").textContent, workspace?.branch]
					.filter(Boolean)
					.join(" / "),
			),
			settings,
			workspace ? action("Review changes", () => sheetRun(reviewDiff)) : null,
			workspace?.projectId
				? action("Project folders", () =>
						sheetRun(() =>
							projectFolders(
								{
									id: workspace.projectId,
									name: workspace.projectName || workspace.name,
								},
								workspace,
							),
						),
					)
				: null,
			action("New workspace", () => sheetRun(chooseProject)),
			action("Manage projects", () => sheetRun(showProjects), "ghost"),
			sessionId ? action("Delete chat", deleteChat, "ghost danger") : null,
		),
	);
};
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
	el("access").before(el("status"));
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
	lastChats.clear();
	drawer.reset();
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
	const firstMessage = el("first-message").value.trim();
	const origin = el("session").value;
	let source;
	if (transfer) {
		const latest = await workspaceChats(workspaceId, origin, true);
		source = latest.find((chat) => chat.sessionId === origin);
		if (
			!source ||
			!canTransfer(source) ||
			source.harness === `${target.presetId}-acp`
		)
			throw Error("Wait for a completed turn and choose a different agent.");
	}
	const id = await operation(
		JSON.stringify([
			workspaceId,
			target.id,
			accountSelection,
			modelId,
			transfer ? origin : "new",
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
			if (firstMessage || firstFiles.length) {
				const first = {
					id: created.sessionId,
					files: firstFiles,
					text: firstMessage,
					commandId: uuid(),
				};
				drafts.set(first.id, first);
				try {
					const content = await messageContent(
						first.text,
						first.files,
						(label) => {
							el("launch-error").textContent = label;
						},
					);
					await api("send", {
						sessionId: first.id,
						commandId: first.commandId,
						clientId: first.commandId,
						content,
					});
					drafts.delete(first.id);
				} catch (error) {
					if (error instanceof Unauthorized) throw error;
					el("status").textContent =
						"Chat opened. Check your first message before retrying.";
				}
			}
			launcher.close();
			navigationDrawer.close();
			return created.sessionId;
		},
	);
	await list(id, true);
}
function launch(transfer) {
	return run(async () => {
		launcher.inert = true;
		el("launch-error").textContent = transfer
			? "Continuing chat…"
			: "Opening chat…";
		try {
			await start(transfer);
		} finally {
			launcher.inert = false;
		}
	});
}
el("new").onclick = () => launch(false);
el("transfer").onclick = () => launch(true);
el("first-message").oninput = showLaunchMode;
el("workspace").onchange = () => {
	showWorkspaceName();
	choices().catch(report);
	run(() => list());
};
el("session").onchange = () => {
	showChatAgent();
	run(history);
};
const composer = el("composer");
const drafts = new Map();
let draft;
const previews = el("previews");
const firstTray = fileTray(
	firstInput,
	el("first-message"),
	el("first-previews"),
	() => firstFiles,
	showLaunchMode,
	el("launch-error"),
);
const chatTray = fileTray(
	composer.attachment,
	composer.message,
	previews,
	() => draft.files,
	() => {
		changedDraft();
		if (watchEnd) goLatest();
	},
	el("status"),
);
function selectDraft(id) {
	draft = drafts.get(id) ?? { files: [], text: "", id };
	composer.message.value = draft.text;
	showSuggestions();
	composer.message.disabled = !id;
	composer.attachment.disabled = !id || !!sending;
	chatTray.render();
}
function changedDraft() {
	draft.commandId = null;
	draft.text = composer.message.value;
	showSuggestions();
	if (!draft.text && !draft.files.length) drafts.delete(draft.id);
	else drafts.set(draft.id, draft);
}
composer.message.oninput = changedDraft;
function fileTray(input, message, tray, getFiles, changed, status) {
	const urls = [];
	function render() {
		for (const url of urls) URL.revokeObjectURL(url);
		urls.length = 0;
		tray.replaceChildren(
			...getFiles().map(({ file, uploaded }, index) => {
				const tile = node("div", { class: "preview", title: file.name });
				const remove = node(
					"button",
					{
						type: "button",
						"aria-label": `Remove ${file.name}`,
						onclick: () => {
							getFiles().splice(index, 1);
							render();
							changed();
						},
					},
					"×",
				);
				const details = () => {
					const size =
						file.size < 1024
							? `${file.size} B`
							: file.size < 1048576
								? `${Math.ceil(file.size / 1024)} KiB`
								: `${(file.size / 1048576).toFixed(1)} MiB`;
					const extension =
						file.name.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toUpperCase() ??
						"File";
					tile.classList.add("document");
					tile.replaceChildren(
						node("b", { dir: "auto" }, file.name),
						node(
							"span",
							{},
							`${extension} · ${size}${uploaded ? " · Uploaded" : ""}`,
						),
						remove,
					);
				};
				if (/^image\/(png|jpeg|webp|gif|avif)$/i.test(file.type)) {
					const url = URL.createObjectURL(file);
					urls.push(url);
					const img = node("img", { alt: file.name, src: url });
					img.onerror = details;
					tile.append(
						node(
							"button",
							{
								type: "button",
								class: "inspect",
								"aria-label": `Preview ${file.name}`,
								onclick: () => inspectImage(url, file.name),
							},
							img,
						),
						remove,
					);
					if (uploaded) tile.append(node("small", {}, "Uploaded"));
				} else details();
				return tile;
			}),
		);
	}
	function add(files) {
		if (input.disabled || !files.length) return;
		const selected = getFiles();
		const skipped = [];
		const before = selected.length;
		for (const file of files) {
			try {
				validateFiles(selected, [file]);
				selected.push({ file });
			} catch (error) {
				skipped.push(error.message);
			}
		}
		status.textContent = [...new Set(skipped)].join(" ");
		if (selected.length === before) return;
		render();
		tray.scrollLeft = tray.scrollWidth;
		changed();
	}
	input.onchange = () => {
		const files = Array.from(input.files);
		input.value = "";
		add(files);
	};
	message.onpaste = (event) => {
		if (!event.clipboardData?.files.length) return;
		event.preventDefault();
		add(event.clipboardData.files);
	};
	const row = message.closest(".composer-row");
	row.ondragover = (event) => {
		if (event.dataTransfer.types.includes("Files")) event.preventDefault();
	};
	row.ondrop = (event) => {
		if (!event.dataTransfer.files.length) return;
		event.preventDefault();
		add(event.dataTransfer.files);
	};
	return { render };
}
async function messageContent(text, files, progress) {
	const content = text ? [{ type: "text", text }] : [];
	content.push(
		...(await uploadFiles(files, upload, (index, sent) =>
			progress(
				`Uploading ${index + 1} of ${files.length}…${sent === undefined ? "" : ` ${Math.floor(sent * 100)}%`}`,
			),
		)),
	);
	return content;
}
function encode(blob) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onerror = () => reject(reader.error);
		reader.onload = () => resolve(reader.result.split(",")[1]);
		reader.readAsDataURL(blob);
	});
}
async function upload(file, partial, progress) {
	if (file.size > singleRequestLimit)
		return uploadInPieces(file, partial, { api, encode, progress });
	return api("upload", {
		data: { kind: "base64", data: await encode(file) },
		mediaType: uploadType(file),
		originalFilename: file.name,
	});
}
function lockComposer(locked) {
	showSuggestions();
	composer.message.readOnly = locked;
	composer.attachment.disabled = locked;
	el("session").disabled = locked || !sessions.length;
	el("switch-agent").disabled = locked;
	for (const button of document.querySelectorAll(".launch-chat"))
		button.disabled = locked || !currentWorkspace();
	for (const button of previews.querySelectorAll("button"))
		button.disabled = locked;
	activity();
}
async function resumeChat({ sessionId, ...source }) {
	if (!source.harnessSessionId)
		throw Error("No saved agent session to resume.");
	const workspaceId = el("workspace").value;
	const accountSelection = await sessionAccount(workspaceId, source);
	const resumed = await operation(
		`resume|${sessionId}`,
		({ commandId, terminalId }) =>
			api("start", {
				workspaceId,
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
	return resumed.sessionId;
}
form("composer", async (data) => {
	if (sending || connection || !navigator.onLine) return;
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
		if (source && (!source.live || timeline.session?.status === "dead")) {
			sessionId = await resumeChat(source);
			drafts.delete(current.id);
			current.id = sessionId;
			drafts.set(sessionId, current);
			await list(sessionId, true);
			lockComposer(true);
		}
		if (current !== draft || current.id !== el("session").value)
			throw Error("Chat changed. Please retry.");
		const view = timeline;
		if (!current.commandId) {
			current.commandId = uuid();
			current.steer =
				view.running && !queueFollowUp
					? { expectedTurnId: view.turn.id }
					: undefined;
		}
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
		el("welcome").hidden = true;
		el("transcript").append(row);
		goLatest();
		const content = await messageContent(text, current.files, (label) => {
			sending = label;
			activity();
		});
		if (view !== timeline || current !== draft)
			throw Error("Chat changed. Please retry.");
		sending = "Sending…";
		view.waiting = true;
		activity();
		const result = await api("send", {
			sessionId,
			commandId,
			clientId: commandId,
			softSteer: current.steer,
			content,
		});
		if (result?.queued) view.waiting = false;
		if (echo?.id === commandId) {
			if (current.files.length && row.isConnected) {
				row.replaceChildren();
				showUserContent(row, content);
				if (watchEnd) goLatest();
			}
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
		if (current === draft) {
			chatTray.render();
			showWelcome();
		}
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
		const agent = agents.find((a) => a.id === el("agent").value);
		const runId = choiceRun;
		const accountSelection = el("account").value || undefined;
		if (!workspaceId || !agent)
			throw Error("Select a workspace and an agent first.");
		const harness = `${agent.presetId}-acp`;
		const result = await api("discover", {
			workspaceId,
			harness,
			agentConfigId: agent.id,
		});
		if (runId !== choiceRun) return;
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
						JSON.stringify([
							"import",
							workspaceId,
							agent.id,
							accountSelection,
							session.sessionId,
						]),
						({ commandId, terminalId }) =>
							api("start", {
								workspaceId,
								harness,
								commandId,
								terminalId,
								agentConfigId: agent.id,
								accountSelection,
								strictResume: true,
								resume: { harnessSessionId: session.sessionId },
							}),
					);
					choices.replaceChildren();
					await list(created.sessionId, true);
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
	const current = currentWorkspace();
	el("workspace-name").textContent = current
		? current.projectName
			? `${current.projectName} · ${current.name}`
			: current.name
		: "Choose…";
	for (const trigger of document.querySelectorAll(".launch-chat"))
		trigger.disabled = !current || !!sending;
	drawer.update(allWorkspaces, sessions);
}
const lastChats = new Map();
const drawer = navigation({
	api,
	node,
	icon,
	logo: agentLogo,
	hasDraft: (id) => drafts.has(id),
	createWorkspace: (project) => showNewWorkspace(project),
	selectChat: (workspaceId, sessionId) =>
		run(async () => {
			if (workspaceId !== el("workspace").value || !sessionId) {
				await openWorkspace(workspaceId, sessionId);
			} else if (sessionId !== el("session").value) {
				await list(sessionId, true);
			}
			navigationDrawer.close();
		}),
});
const currentWorkspace = () =>
	allWorkspaces.find((w) => w.id === el("workspace").value);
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
	sheet.scrollTop = 0;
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
async function accountSheet({ provider, load, choose }) {
	const title = "Switch account";
	openSheet(title, node("p", { class: "hint" }, "Loading accounts…"));
	await sheetRun(async () => {
		const accounts = await load();
		if (!sheet.open) return;
		const choices = accounts?.choices?.filter((a) => !a.managed) ?? [];
		openSheet(
			title,
			node(
				"p",
				{ class: "hint" },
				choices.length
					? `This chat continues on the account you pick. New ${provider} chats on this host use it too.`
					: "No other account can take over now. Add an account or sign in to one in the Mac app.",
			),
			node(
				"ul",
				{ class: "rows" },
				accounts?.current && accountRow(accounts.current, "In use"),
				choices.map((account) =>
					accountRow(
						account.name,
						account.api
							? "Billed per token"
							: account.percent === null
								? "Usage unavailable"
								: `${Math.round(account.percent)}% used`,
						() => {
							sheet.close();
							choose(account);
						},
					),
				),
			),
		);
	});
}
function accountRow(name, detail, onclick) {
	const text = [
		node("span", { class: "row-title" }, name),
		node("span", { class: "row-sub" }, detail),
	];
	return node(
		"li",
		{ class: onclick ? "row" : "row current" },
		onclick
			? node("button", { type: "button", class: "row-main", onclick }, text)
			: node("div", { class: "row-main" }, text),
	);
}
const showRecovery = chatRecovery({
	box: el("recovery"),
	node,
	api,
	uuid,
	accountSheet,
	current: () => ({
		sessionId: el("session").value,
		workspaceId: el("workspace").value,
		chat: chatAgent()?.chat,
		session: timeline.session,
		timeline,
		ready: navigator.onLine && !connection && !sending,
	}),
	work: (label, task) =>
		run(async () => {
			sending = label;
			lockComposer(true);
			try {
				await task();
			} finally {
				sending = "";
				lockComposer(false);
			}
		}),
	resume: resumeChat,
	open: (sessionId) => list(sessionId, true),
	newChat: () => openLauncher("new"),
	changeModel: () => el("chat-actions").click(),
});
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
let refreshRecent;
function openNavigation() {
	if (navigationDrawer.open) return;
	drawer.update(allWorkspaces, sessions);
	drawer.open();
	const current = generation;
	fetchWorkspaces()
		.then((list) => {
			if (current !== generation || !navigationDrawer.open) return;
			allWorkspaces = list;
			showWorkspaceName();
		})
		.catch(report);
	navigationDrawer.showModal();
	clearInterval(refreshRecent);
	refreshRecent = setInterval(() => {
		if (
			!document.hidden &&
			!sheet.open &&
			!launcher.open &&
			!el("find-chat").value
		)
			drawer.refresh();
	}, 15000);
	navigationButton.setAttribute("aria-expanded", "true");
	el("close-navigation").focus();
}
navigationButton.onclick = openNavigation;
el("close-navigation").onclick = () => navigationDrawer.close();
navigationDrawer.onclose = () => {
	navigationButton.setAttribute("aria-expanded", String(navigationDrawer.open));
	clearInterval(refreshRecent);
};
navigationDrawer.onclick = (event) => {
	if (event.target === navigationDrawer) navigationDrawer.close();
};
phoneLayout.addEventListener("change", placeNavigation);
placeNavigation();

async function openWorkspace(id, sessionId) {
	if (!id) throw Error("The host did not return a workspace.");
	await load(id, sessionId, true);
	sheet.close();
	navigationDrawer.close();
}
async function startWorkspace(id) {
	await openWorkspace(id);
	if (!sessions.length) openLauncher("new");
}
function showWelcome() {
	const welcome = el("welcome");
	const workspace = currentWorkspace();
	const session = chatAgent();
	welcome.hidden = Boolean(
		el("session").value && (rows.size || connection === "Loading chat…"),
	);
	if (welcome.hidden) return;
	welcome.replaceChildren(
		session ? agentLogo(session.preset) : icon("branch"),
		node(
			"h2",
			{},
			session
				? "What should we work on?"
				: (workspace?.name ?? "Start a workspace"),
		),
		node(
			"p",
			{ class: "hint" },
			[workspace?.projectName, workspace?.branch].filter(Boolean).join(" / "),
		),
	);
	if (!session)
		welcome.append(
			node(
				"button",
				{
					type: "button",
					class: "primary",
					onclick: () => (workspace ? openLauncher("new") : run(chooseProject)),
				},
				workspace ? "New chat" : "New workspace",
			),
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
async function projectFolders(project, workspace) {
	const projectId = project.id;
	const folders = workspace
		? await api("workspaceFolders", { workspaceId: workspace.id })
		: await api("projectFolders", { projectId });
	const refresh = () => projectFolders(project, workspace);
	const change = (name, input) =>
		sheetRun(async () => {
			const result = await api(name, input);
			if (name === "isolateFolder" && !result.isolated)
				throw Error("Could not isolate this folder.");
			await refresh();
		});
	const list = folders.map((folder) => {
		const controls = node("div", { class: "sheet-actions" });
		if (folder.isGitRepo) {
			const toggle = node("input", {
				type: "checkbox",
				checked: folder.isolateInWorktrees,
			});
			toggle.onchange = () => {
				const enabled = toggle.checked;
				toggle.checked = folder.isolateInWorktrees;
				change("folderWorktrees", {
					id: folder.id,
					isolateInWorktrees: enabled,
				});
			};
			controls.append(
				node(
					"label",
					{ class: "folder-toggle" },
					toggle,
					"Worktree per new workspace",
				),
			);
			if (
				workspace?.type === "worktree" &&
				folder.isolateInWorktrees &&
				!folder.isolated
			)
				controls.append(
					action("Isolate here", () =>
						change("isolateFolder", {
							workspaceId: workspace.id,
							folderId: folder.id,
						}),
					),
				);
		}
		controls.append(
			action(
				"Remove",
				() => {
					if (
						confirm(
							`Remove ${folder.path} from all workspaces in ${project.name}? The files stay on the host.`,
						)
					)
						change("removeFolder", { id: folder.id });
				},
				"ghost danger",
			),
		);
		return node(
			"section",
			{ class: "group stack" },
			node("strong", {}, folder.name),
			node("span", { class: "row-sub" }, folder.path),
			node(
				"span",
				{ class: "hint" },
				[
					folder.exists
						? folder.isGitRepo
							? "Git repository"
							: "Folder"
						: "Missing",
					folder.branch,
					workspace ? (folder.isolated ? "Isolated" : "Shared") : null,
				]
					.filter(Boolean)
					.join(" · "),
			),
			controls,
		);
	});
	openSheet(
		`Folders · ${project.name}`,
		node(
			"div",
			{ class: "stack" },
			node(
				"p",
				{ class: "hint" },
				"Extra folders apply to all workspaces in this project. Start a new chat to use newly added folders.",
			),
			action(
				"Add folder",
				() =>
					pickFolder(
						"Add a folder to the project",
						undefined,
						(path) => change("addFolder", { projectId, path }),
						() => sheetRun(refresh),
					),
				"primary",
			),
			...list,
			action("Manage projects", () => sheetRun(showProjects), "ghost"),
		),
	);
}
async function showProjects() {
	const [projects, workspaces] = await Promise.all([
		api("projects"),
		fetchWorkspaces(),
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
							"aria-label": `Folders in ${project.name}`,
							onclick: () => sheetRun(() => projectFolders(project)),
						},
						icon("folder"),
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
				{
					type: "button",
					class: "primary",
					onclick: () => sheetRun(beginProject),
				},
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
	await startWorkspace(created.workspace.id);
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
el("add-workspace").onclick = () => run(chooseProject);
async function chooseProject() {
	const projects = await api("projects");
	const current = currentWorkspace();
	const ordered = projects
		.slice()
		.sort(
			(a, b) =>
				Number(b.id === current?.projectId) -
					Number(a.id === current?.projectId) || a.name.localeCompare(b.name),
		);
	openSheet(
		"New workspace",
		node(
			"div",
			{ class: "stack" },
			action("New project", () => sheetRun(beginProject), "primary"),
			action("Session without a project", () => sheetRun(newSession)),
			ordered.length
				? node("span", { class: "caption" }, "Choose a project")
				: null,
			ordered.map((project) =>
				node(
					"button",
					{
						type: "button",
						class: "row-main project-option",
						onclick: () => showNewWorkspace(project),
					},
					node("span", { class: "row-title" }, project.name),
					node("span", { class: "row-sub" }, project.repoPath),
				),
			),
		),
	);
}
function showNewWorkspace(project) {
	const projectSpaces = allWorkspaces.filter((w) => w.projectId === project.id);
	const local = projectSpaces.find((w) => w.type === "local");
	const reference = local ?? projectSpaces[0];
	const field = (label, control) =>
		node(
			"label",
			{ class: "field" },
			node("span", { class: "caption" }, label),
			control,
		);
	const input = (name, placeholder) =>
		node("input", {
			name,
			placeholder,
			autocapitalize: "off",
			autocorrect: "off",
			spellcheck: "false",
		});
	const name = input("name", "Optional display name");
	const branch = input("branch", "New or existing branch");
	const base = input("base", "Project default");
	const pr = input("pr", "Pull request number");
	pr.type = "number";
	pr.min = "1";
	pr.step = "1";
	pr.required = true;
	const branches = node("datalist", { id: "branches" });
	for (const control of [branch, base])
		control.setAttribute("list", "branches");
	if (reference)
		api("branches", { workspaceId: reference.id })
			.then(({ branches: list }) => {
				branches.replaceChildren(
					...list.map(({ name }) => new Option(name, name)),
				);
			})
			.catch(() => {});
	const checkout = node(
		"select",
		{},
		new Option("Branch in its own worktree", "worktree"),
		new Option("Pull request", "pr"),
		new Option("Main checkout", "local"),
	);
	const fields = node("div", { class: "stack" });
	const submit = node("button", { type: "submit", class: "primary" });
	const form = node(
		"form",
		{ class: "stack" },
		field("Checkout", checkout),
		fields,
		branches,
		submit,
		action("Choose another project", () => sheetRun(chooseProject), "ghost"),
	);
	checkout.onchange = () => {
		const main = checkout.value === "local";
		fields.replaceChildren(
			...(main
				? [
						node(
							"p",
							{ class: "hint" },
							"Use the project folder and its current branch.",
						),
					]
				: checkout.value === "pr"
					? [field("Pull request", pr)]
					: [
							field("Workspace name", name),
							field("Branch", branch),
							field("Base for a new branch", base),
						]),
		);
		submit.textContent =
			main && local ? "Open main checkout" : "Create workspace";
	};
	checkout.onchange();
	let pending;
	form.onsubmit = (event) => {
		event.preventDefault();
		sheetRun(async () => {
			const value = checkout.value;
			if (value === "local" && local) return startWorkspace(local.id);
			const input = {
				projectId: project.id,
				checkout: value === "local" ? "local" : "worktree",
			};
			if (value === "pr") input.pr = pr.valueAsNumber;
			if (value === "worktree") {
				if (name.value.trim()) input.name = name.value.trim();
				if (branch.value.trim()) input.branch = branch.value.trim();
				if (base.value.trim()) input.baseBranch = base.value.trim();
			}
			const key = JSON.stringify(input);
			if (pending?.key !== key) pending = { key, id: uuid() };
			submit.textContent = "Opening workspace…";
			form.inert = true;
			try {
				const result = await api("openWorkspace", { ...input, id: pending.id });
				await startWorkspace(result.workspace.id);
			} finally {
				form.inert = false;
				submit.textContent = "Create workspace";
			}
		});
	};
	openSheet(`New workspace in ${project.name}`, form);
}
async function pickFolder(
	title,
	start,
	onPick,
	back = () => sheetRun(() => showNewProject()),
	selected,
) {
	const checked = new Set();
	const label = () =>
		checked.size ? `Add folders (${checked.size})` : "Use this folder";
	let current = start;
	const render = async () => {
		const listing = await api("browse", { path: current }).catch((error) => {
			if (!current) throw error;
			current = undefined;
			return api("browse", {});
		});
		current = listing.path;
		const confirmFolder = action(
			label(),
			() =>
				onPick(selected ? (checked.size ? [...checked] : [current]) : current),
			"primary",
		);
		const mainHint =
			selected && projectDraft.mode === "folder"
				? node("span", { class: "row-sub", "aria-live": "polite" })
				: null;
		const updateMain = () => {
			if (!mainHint) return;
			const main = selected[0] ?? checked.values().next().value;
			mainHint.textContent = main
				? `Main folder · ${main}`
				: "The first folder is primary.";
		};
		updateMain();
		const checkbox = (entry) => {
			const path = `${listing.path.replace(/\/$/, "")}/${entry.name}`;
			return node(
				"label",
				{ class: "folder-choice" },
				node("input", {
					type: "checkbox",
					"aria-label": path,
					checked: selected.includes(path) || checked.has(path),
					disabled: selected.includes(path),
					onchange: (event) => {
						if (event.target.checked) checked.add(path);
						else checked.delete(path);
						confirmFolder.textContent = label();
						updateMain();
					},
				}),
			);
		};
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
			mainHint,
			node(
				"ul",
				{ class: "rows folders" },
				listing.entries
					.filter((entry) => entry.isDirectory)
					.map((entry) =>
						node(
							"li",
							{ class: "row" },
							selected ? checkbox(entry) : null,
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
				confirmFolder,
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
					{ type: "button", class: "ghost", onclick: back },
					"Back",
				),
			),
		);
	};
	await sheetRun(render);
}
let projectDraft;
function beginProject() {
	projectDraft = {
		mode: "folder",
		parentDir: "",
		url: "",
		name: "",
		folder: [],
		clone: [],
		empty: [],
	};
	return showNewProject();
}
function projectFolderList(mode) {
	const paths = projectDraft[mode];
	const editable = mode === "folder";
	const update = (next) => {
		projectDraft[mode] = next;
		return sheetRun(() => showNewProject(mode));
	};
	const list = paths.map((path, index) => {
		const rest = () => paths.filter((item) => item !== path);
		const main = editable && index === 0;
		return node(
			"li",
			{ class: main ? "row current" : "row" },
			node(
				"div",
				{ class: "group-title" },
				node("strong", {}, path.split("/").filter(Boolean).at(-1) || path),
				node("span", { class: "row-sub", title: path }, path),
			),
			editable
				? main
					? node("span", { class: "main-folder" }, "Main folder")
					: action("Make primary", () => update([path, ...rest()]), "ghost")
				: null,
			node(
				"button",
				{
					type: "button",
					class: "icon-button",
					"aria-label": `Remove ${path}`,
					onclick: () => update(rest()),
				},
				"×",
			),
		);
	});
	return node(
		"div",
		{ class: "stack" },
		editable
			? node(
					"p",
					{ class: "hint" },
					"The first folder is primary. Paradev initializes Git there if needed.",
				)
			: node("span", { class: "caption" }, "Extra folders"),
		list.length ? node("ul", { class: "rows project-draft" }, list) : null,
		action(editable && !paths.length ? "Browse folders" : "Add folder", () =>
			pickFolder(
				"Browse folders",
				projectDraft.parentDir,
				(picked) => update([...new Set([...paths, ...picked])]),
				() => sheetRun(() => showNewProject(mode)),
				paths,
			),
		),
	);
}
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
	const paths = projectDraft[projectDraft.mode];
	const project =
		mode.kind === "importLocal" && paths.length > 1
			? await api("createGroup", {
					name,
					primaryPath: paths[0],
					folders: paths.slice(1),
					initIfNeeded: true,
				})
			: await api("createProject", { name, mode });
	const failed = [];
	if (mode.kind !== "importLocal") {
		for (const path of paths) {
			try {
				await api("addFolder", { projectId: project.projectId, path });
			} catch (error) {
				if (error instanceof Unauthorized) throw error;
				failed.push(path);
			}
		}
	}
	const workspaces = await api("workspaces");
	let workspace = workspaces.find(
		(w) => w.projectId === project.projectId && w.type === "local",
	);
	if (!workspace) {
		const created = await api("openWorkspace", {
			projectId: project.projectId,
			checkout: "local",
		});
		workspace = created.workspace;
	}
	await startWorkspace(workspace?.id);
	if (failed.length)
		report(Error(`Project created. Could not add ${failed.join(", ")}.`));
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
		const main = projectDraft.folder[0];
		body = node(
			"div",
			{ class: "stack" },
			projectFolderList(mode),
			main
				? action(
						"Create project",
						() =>
							sheetRun(() =>
								createProject(
									{ kind: "importLocal", repoPath: main, initIfNeeded: true },
									main.split("/").filter(Boolean).at(-1),
								),
							),
						"primary",
					)
				: null,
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
			projectFolderList(mode),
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
			projectFolderList(mode),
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
function deleteChat() {
	sheet.close();
	return run(async () => {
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
}
document.addEventListener("visibilitychange", () => {
	if (document.hidden) return;
	if (!el("dashboard").hidden) {
		if (navigationDrawer.open || !phoneLayout.matches) drawer.refresh();
		if (stream?.readyState === WebSocket.OPEN) {
			const current = generation;
			workspaceChats(el("workspace").value, el("session").value)
				.then((latest) => {
					if (current !== generation) return;
					if (latest.some((s) => s.sessionId === el("session").value)) {
						sessions = latest;
						select(
							"session",
							sessions.map((s) => [s.sessionId, s.title ?? s.harness]),
							el("session").value,
						);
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
const viewport = window.visualViewport;
const standalone = matchMedia("(display-mode: standalone)");
function fitViewport() {
	if (viewport && Math.abs(viewport.scale - 1) > 0.01) return;
	const root = document.documentElement;
	const visible = viewport?.height || window.innerHeight;
	const inset = window.innerHeight - visible;
	const keyboard = inset > 100;
	// WebKit reports temporary viewport offsets during overscroll, even with no keyboard.
	const top = keyboard
		? Math.min(inset, Math.max(0, viewport?.offsetTop ?? 0))
		: 0;
	const fullscreen =
		(navigator.standalone ||
			(standalone.matches && /iPhone|iPad|iPod/.test(navigator.userAgent))) &&
		Math.abs(screen.width - window.innerWidth) < 2;
	const gap = screen.height - visible;
	// Home Screen WebKit can subtract the status bar from the viewport even with viewport-fit=cover.
	const height =
		fullscreen && !keyboard && Math.abs(gap) <= 100 ? screen.height : visible;
	if (
		root.style.getPropertyValue("--view-height") === `${height}px` &&
		root.style.getPropertyValue("--view-top") === `${top}px` &&
		root.hasAttribute("data-keyboard") === keyboard
	)
		return;
	root.style.setProperty("--view-height", `${height}px`);
	root.style.setProperty("--view-top", `${top}px`);
	root.toggleAttribute("data-keyboard", keyboard);
	if (watchEnd) goLatest();
}
let viewportFrame;
function scheduleViewport() {
	if (viewportFrame) return;
	viewportFrame = requestAnimationFrame(() => {
		viewportFrame = null;
		fitViewport();
	});
}
viewport?.addEventListener("resize", scheduleViewport);
viewport?.addEventListener("scroll", scheduleViewport);
window.addEventListener("resize", scheduleViewport);
window.addEventListener("pageshow", scheduleViewport);
document.addEventListener("visibilitychange", scheduleViewport);
standalone.addEventListener("change", scheduleViewport);
fitViewport();
const restore = () =>
	load(sessionStorage.getItem("workspace"), sessionStorage.getItem("session"));
await run(restore);
const resumed = storedRequest();
if (resumed && !el("access").hidden) follow(resumed);
