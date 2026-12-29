const el = (id) => document.getElementById(id);
const search = el("find-chat");
const pageSize = 7;

export function navigation({
	api,
	node,
	icon,
	logo,
	selectChat,
	createWorkspace,
	hasDraft,
}) {
	let recent = [];
	let results = [];
	let current = [];
	let workspaces = [];
	let request = 0;
	let timer;
	let expanded = false;

	function render() {
		const filter = search.value.trim().toLowerCase();
		const byId = new Map(
			workspaces.map((workspace) => [workspace.id, workspace]),
		);
		const matches = (workspace) =>
			[workspace.name, workspace.projectName, workspace.branch].some((value) =>
				value?.toLowerCase().includes(filter),
			);
		const groups = new Map();
		for (const workspace of workspaces) {
			if (!matches(workspace)) continue;
			const key = workspace.projectId ?? "";
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key).push(workspace);
		}
		el("workspace-list").replaceChildren(
			...Array.from(groups.values(), (group) => {
				const first = group[0];
				const name = first.projectName || "Sessions";
				return node(
					"section",
					{ class: "workspace-group" },
					node(
						"h3",
						{},
						icon("folder"),
						node("span", {}, name),
						first.projectId &&
							node(
								"button",
								{
									type: "button",
									"aria-label": `New workspace in ${name}`,
									onclick: () => createWorkspace({ id: first.projectId, name }),
								},
								icon("plus"),
							),
					),
					group.map((w) =>
						node(
							"button",
							{
								type: "button",
								"aria-current": w.id === el("workspace").value ? "true" : null,
								onclick: () => selectChat(w.id),
							},
							icon("branch"),
							node(
								"span",
								{},
								w.name,
								w.branch && w.branch !== w.name
									? node("small", {}, w.branch)
									: null,
							),
						),
					),
				);
			}),
		);
		const chats = new Map(
			[...recent, ...results].map((chat) => [chat.sessionId, chat]),
		);
		for (const chat of current) {
			const newer = chats.get(chat.sessionId);
			if (!newer || chat.updatedAt > newer.updatedAt)
				chats.set(chat.sessionId, chat);
		}
		const visible = [...chats.values()]
			.filter((chat) => {
				const workspace = byId.get(chat.scopeId);
				return (
					workspace &&
					(matches(workspace) ||
						chat.title?.toLowerCase().includes(filter) ||
						chat.harness?.toLowerCase().includes(filter))
				);
			})
			.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
		const limit = expanded || filter ? visible.length : pageSize;
		const active = visible.findIndex(
			(entry) => entry.sessionId === el("session").value,
		);
		if (active >= limit)
			visible.splice(limit - 1, 0, ...visible.splice(active, 1));
		el("drawer-chats").hidden = !visible.length;
		el("chat-heading").textContent = filter ? "Matching chats" : "Recent chats";
		el("more-chats").hidden = visible.length <= limit;
		el("chat-list").replaceChildren(
			...visible.slice(0, limit).map((chat) => {
				const workspace = byId.get(chat.scopeId);
				const agent = chat.harness?.replace(/-acp$/, "");
				const state = {
					running: "Working",
					starting: "Starting",
					awaiting_input: "Needs input",
				}[chat.status];
				return node(
					"button",
					{
						type: "button",
						"aria-current":
							chat.sessionId === el("session").value ? "true" : null,
						onclick: () => selectChat(workspace.id, chat.sessionId),
					},
					["claude", "codex"].includes(agent) ? logo(agent) : icon("chat"),
					node(
						"span",
						{},
						chat.title || agent || "Chat",
						node(
							"small",
							{},
							[workspace.projectName, workspace.name]
								.filter(Boolean)
								.join(" / "),
						),
					),
					state || hasDraft(chat.sessionId)
						? node(
								"small",
								{ class: "chat-flag", "data-state": chat.status },
								state ?? "Draft",
							)
						: null,
				);
			}),
		);
		el("nav-state").textContent =
			filter && !visible.length && !groups.size ? "No matches" : "";
	}

	async function refresh() {
		const id = ++request;
		const query = search.value.trim();
		try {
			const list = await api("chats", {
				limit: 200,
				query: query || undefined,
			});
			if (id !== request) return;
			if (query) results = list;
			else recent = list;
			render();
		} catch {
			if (id === request)
				el("nav-state").textContent = "Could not refresh recent chats.";
		}
	}
	search.oninput = () => {
		expanded = false;
		results = [];
		request++;
		clearTimeout(timer);
		render();
		timer = setTimeout(refresh, 200);
	};
	el("more-chats").onclick = () => {
		expanded = true;
		render();
	};
	return {
		refresh,
		reset() {
			request++;
			clearTimeout(timer);
			current = [];
			recent = [];
			results = [];
			workspaces = [];
			search.value = "";
			render();
		},
		open() {
			search.value = "";
			results = [];
			expanded = false;
			clearTimeout(timer);
			render();
			el("workspace-pane").querySelector(".nav-scroll").scrollTop = 0;
			refresh();
		},
		update(list, sessions) {
			workspaces = list;
			current = sessions.map((chat) => ({
				...chat,
				scopeId: chat.scopeId ?? el("workspace").value,
			}));
			render();
		},
	};
}
