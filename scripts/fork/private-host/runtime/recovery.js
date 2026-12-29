import { copyButton } from "./message.js";

// The choices and the words are those of the official phone app.
// fork-recovery.test.ts compares the choices with its code.
const limitTitles = new Map([
	["five_hour", "5-hour limit reached"],
	["seven_day", "Weekly limit reached"],
	["seven_day_opus", "Weekly Opus limit reached"],
	["seven_day_sonnet", "Weekly Sonnet limit reached"],
	["seven_day_overage_included", "Extra usage limit reached"],
	["overage", "Extra usage limit reached"],
]);
const failures = new Map([
	["crashed", ["The agent crashed", "continue", "newChat"]],
	["timeout", ["The agent stopped responding", "continue", "changeModel"]],
	["auth", ["The agent is signed out", "continue"]],
	["network", ["Couldn't reach the model provider", "continue", "changeModel"]],
	[
		"model_unavailable",
		["This model isn't available", "changeModel", "continue"],
	],
	[
		"context_too_long",
		["This conversation is too long for the model", "newChat", "continue"],
	],
	["refused", ["The model declined to continue", "continue", "changeModel"]],
	["usage_limit", ["Usage limit reached", "changeModel", "continue"]],
	["session_lost", ["The agent lost this conversation", "continue", "newChat"]],
	["host_stopped", ["Paused when Paradev closed", "continue"]],
	["unknown", ["Task interrupted", "continue", "changeModel"]],
]);
const restarts = new Set(["auth", "crashed", "session_lost"]);
const providers = new Map([
	["claude-acp", "Claude Code"],
	["codex-acp", "Codex"],
]);
const longestTimer = 2 ** 31 - 1;
const agentExit =
	/^(?:Internal error: )?The (?:[\w.-]+ )*Agent process exited unexpectedly\b/i;
const when = new Intl.DateTimeFormat(undefined, {
	month: "short",
	day: "numeric",
	hour: "numeric",
	minute: "2-digit",
});

function failureKind({ status, error }) {
	if (
		status === "interrupted"
			? error?.kind !== "host_stopped"
			: status !== "failed"
	)
		return;
	if (error?.kind && error.kind !== "unknown") return error.kind;
	const message = error?.message.trim() ?? "";
	if (agentExit.test(message)) return "session_lost";
	return /^authentication required\.?$/i.test(message) ? "auth" : "unknown";
}

/** Why the last turn stopped, when a person can do something about it. */
export function chatFailure({ session, turn }, live = true) {
	if (!session || session.usageLimit || !turn) return;
	const kind = failureKind(turn);
	if (!live) return kind;
	if (session.queuePaused) return;
	if (
		session.status === "dead"
			? kind !== "crashed" && kind !== "session_lost"
			: session.status !== "idle"
	)
		return;
	return kind;
}

const continuePrompt = () => [
	{
		type: "text",
		text: "Continue where you left off.",
		continuation: "resume",
	},
];

/** The message that the agent never answered, else a request to continue. */
export function recoveryPrompt({ items, turnOf, turn }) {
	let last;
	for (const item of items.values()) {
		if (item.queued || item.discarded) continue;
		if (turnOf.get(item.id) !== turn.id) {
			if (item.startedAtMs > turn.startedAtMs) return continuePrompt();
		} else if (item.kind === "user_message") {
			if (!last || item.startedAtMs >= last.startedAtMs) last = item;
		} else if (item.kind !== "notice") return continuePrompt();
	}
	const readable = last?.content?.some(
		(part) => part.type === "attachment" || (!part.hidden && part.text?.trim()),
	);
	return readable ? last.content : continuePrompt();
}

/** The command that signs an agent in again. Other text from the host is refused. */
export function loginCommand(harness, command) {
	if (command && /\p{Cc}/u.test(command)) return;
	if (harness === "codex-acp") {
		const login = command ?? "codex login";
		return /^(?:CODEX_HOME='(?:[^']|'\\'')*' )?codex login$/.test(login)
			? `${login} --device-auth`
			: undefined;
	}
	if (harness === "claude-acp") {
		const login = command ?? "claude auth login";
		return /^(?:CLAUDE_CONFIG_DIR='(?:[^']|'\\'')*' )?claude auth login$/.test(
			login,
		)
			? login
			: undefined;
	}
}

export function limitView(limit, now = Date.now()) {
	const { model, resetsAtMs, resumeAtReset, resumesAtMs, window } = limit;
	const waiting = resetsAtMs > now;
	if (resumeAtReset)
		return {
			title: "Resuming at reset",
			detail: [model, resetsAtMs && when.format(resumesAtMs ?? resetsAtMs)],
			action: "cancel_resume_at_reset",
			label: "Cancel the automatic resume",
		};
	return {
		title: limitTitles.get(window) ?? "Usage limit reached",
		detail: [
			model,
			waiting
				? `Resets at ${when.format(resetsAtMs)}`
				: resetsAtMs && "Limit has reset",
		],
		action: waiting ? "resume_at_reset" : "resume",
		label: waiting ? "Resume at reset" : "Try again",
	};
}

/**
 * Keeps the notice above the message box in step with the chat. `current` gives
 * the open chat, `work` runs one action at a time and shows its label.
 */
export function chatRecovery({
	box,
	current,
	node,
	api,
	uuid,
	work,
	resume,
	open,
	newChat,
	changeModel,
	accountSheet,
}) {
	const dismissed = new Set();
	let shown;
	let attempt;
	let timer;

	const send = (sessionId, content) => {
		const commandId = uuid();
		return api("send", { sessionId, commandId, clientId: commandId, content });
	};
	async function goOn({ sessionId, workspaceId, chat, timeline }, kind) {
		const { turn, cursor } = timeline;
		const content = restarts.has(kind)
			? recoveryPrompt(timeline)
			: continuePrompt();
		if (!chat.live) {
			const next = await resume(chat);
			await send(next, content);
			return open(next);
		}
		if (!restarts.has(kind)) {
			await send(sessionId, content);
			dismissed.add(turn.id);
			return;
		}
		const key = JSON.stringify([sessionId, turn.id, cursor]);
		if (attempt?.key !== key) attempt = { key, commandId: uuid() };
		const next = await api("recover", {
			sessionId,
			workspaceId,
			cursor,
			content,
			commandId: attempt.commandId,
		});
		if (typeof next === "string") return open(next);
		attempt = null;
		throw Error("Could not resume the chat.");
	}

	function limitNotice(view) {
		const { sessionId, chat, session, timeline } = view;
		const limit = session.usageLimit;
		const { title, detail, action, label } = limitView(limit);
		const respond = (action, doing) =>
			work(doing, async () => {
				await api("respondToLimit", { sessionId, commandId: uuid(), action });
				if (action === "dismiss") dismissed.add(timeline.turn?.id);
			});
		const provider = providers.get(session.harness);
		const canSwitch = chat.live && provider && !session.backgroundTasks?.length;
		return {
			title,
			detail: detail.filter(Boolean).join(" · "),
			buttons: [
				canSwitch && [
					"Switch account",
					() =>
						accountSheet({
							provider,
							load: () =>
								api("limitAccounts", { sessionId, hitAtMs: limit.hitAtMs }),
							choose: ({ key, name }) =>
								work("Switching account…", async () => {
									const input = { sessionId, hitAtMs: limit.hitAtMs, key };
									if ((await api("switchAccount", input)) !== true)
										throw Error(
											`New ${provider} chats will use ${name}, but this chat could not continue.`,
										);
								}),
						}),
				],
				chat.live
					? [
							label,
							() =>
								respond(
									action,
									action === "resume" ? "Continuing…" : "Updating…",
								),
						]
					: ["Try again", () => work("Continuing…", () => goOn(view))],
			],
			dismiss:
				chat.live && !limit.resumeAtReset
					? () => respond("dismiss", "Updating…")
					: undefined,
		};
	}

	function failureNotice(view, kind) {
		const { chat, session, timeline } = view;
		const { turn, items } = timeline;
		const [title, ...actions] = failures.get(kind) ?? failures.get("unknown");
		const provider = kind === "auth" && providers.get(session.harness);
		const command =
			kind === "auth"
				? loginCommand(session.harness, turn.error?.loginCommand)
				: undefined;
		const queued = Array.from(items.values()).some(
			(item) => item.queued && !item.discarded,
		);
		const canContinue = chat.live
			? !restarts.has(kind) || (!session.backgroundTasks?.length && !queued)
			: chat.harnessSessionId;
		const hasModels =
			chat.live &&
			session.status !== "dead" &&
			session.configOptions?.some((option) => option.category === "model");
		const buttons = {
			continue: canContinue && [
				"Continue",
				() => work("Continuing…", () => goOn(view, kind)),
			],
			changeModel: hasModels && ["Change model", changeModel],
			newChat: ["New chat", newChat],
		};
		return {
			title: provider ? `Sign in to ${provider}` : title,
			detail: command
				? "Run this command in a terminal of this host, then continue here."
				: turn.error?.message,
			command,
			buttons: actions.map((action) => buttons[action]),
			dismiss: () => {
				dismissed.add(turn.id);
				show();
			},
		};
	}

	function draw({ title, detail, command, buttons, dismiss }) {
		box.replaceChildren(
			node(
				"header",
				{},
				node("strong", {}, title),
				dismiss &&
					node(
						"button",
						{
							type: "button",
							class: "ghost",
							"aria-label": "Dismiss",
							onclick: dismiss,
						},
						"✕",
					),
			),
			...[
				detail && node("p", { class: "hint" }, detail),
				command &&
					node(
						"div",
						{ class: "reply" },
						node("code", {}, command),
						copyButton(() => command),
					),
			].filter(Boolean),
			node(
				"div",
				{ class: "sheet-actions" },
				buttons.filter(Boolean).map(([label, onclick], index) =>
					node(
						"button",
						{
							type: "button",
							class: index ? "secondary" : "primary",
							onclick,
						},
						label,
					),
				),
			),
		);
	}

	function show() {
		clearTimeout(timer);
		const view = current();
		const { chat, session, timeline } = view;
		const limit = chat && session?.usageLimit;
		const { turn, waiting } = timeline;
		const kind =
			chat && !limit && !waiting && !dismissed.has(turn?.id)
				? chatFailure(timeline, chat.live)
				: undefined;
		box.hidden = !limit && !kind;
		box.inert = !view.ready;
		if (box.hidden) {
			shown = undefined;
			return;
		}
		const wait = limit?.resetsAtMs - Date.now();
		if (wait > 0) timer = setTimeout(show, Math.min(wait + 500, longestTimer));
		const notice = limit ? limitNotice(view) : failureNotice(view, kind);
		const labels = notice.buttons.map((button) => button?.[0]);
		const key = JSON.stringify([
			view.sessionId,
			turn?.id,
			limit?.hitAtMs,
			{ ...notice, buttons: labels },
		]);
		if (key === shown) return;
		shown = key;
		draw(notice);
	}
	return show;
}
