function element(tag, text) {
	const el = document.createElement(tag);
	if (text !== undefined) el.textContent = text;
	return el;
}
function inline(el, text) {
	const tokens =
		/`([^`\n]+)`|\*\*([^*\n]+)\*\*|(?<!!)\[([^[\]\n]+)\]\((https?:\/\/(?:[^\s()]|\([^()\s]*\))+)\)/gi;
	let at = 0;
	for (const match of text.matchAll(tokens)) {
		if (match.index > at) el.append(text.slice(at, match.index));
		const [raw, code, bold, label, href] = match;
		if (code) el.append(element("code", code));
		else if (bold) el.append(element("b", bold));
		else if (URL.canParse(href)) {
			const link = element("a", label);
			link.href = href;
			link.target = "_blank";
			link.rel = "noopener noreferrer";
			el.append(link);
		} else el.append(raw);
		at = match.index + raw.length;
	}
	if (at < text.length) el.append(text.slice(at));
}
export function copyButton(read) {
	const copy = element("button", "Copy");
	copy.type = "button";
	copy.className = "copy-text";
	copy.onclick = async () => {
		try {
			await navigator.clipboard.writeText(read());
			copy.textContent = "Copied";
		} catch {
			copy.textContent = "Copy unavailable";
		}
		setTimeout(() => {
			copy.textContent = "Copy";
		}, 1800);
	};
	return copy;
}
export function diffText(patch) {
	const fragment = document.createDocumentFragment();
	for (const line of patch.split("\n")) {
		const span = element("span", `${line}\n`);
		if (line.startsWith("+")) span.className = "addition";
		if (line.startsWith("-")) span.className = "deletion";
		fragment.append(span);
	}
	return fragment;
}
function cells(line) {
	return line
		.trim()
		.replace(/^\||\|$/g, "")
		.split(/(?<!\\)\|/)
		.map((cell) => cell.trim().replaceAll("\\|", "|"));
}
function tableRow(values, tag) {
	const row = element("tr");
	for (const value of values) {
		const cell = element(tag);
		inline(cell, value);
		row.append(cell);
	}
	return row;
}
function block(line) {
	if (!line.trim()) return element("br");
	const heading = /^#{1,6}\s+(.+)/.exec(line);
	const bullet = /^\s*[-*+]\s+/.exec(line);
	const result = element(heading ? "h3" : "div");
	if (bullet) result.className = "bullet";
	inline(
		result,
		heading?.[1] ?? (bullet ? line.slice(bullet[0].length) : line),
	);
	return result;
}

const streams = new WeakMap();

// Only the unfinished line is provisional. Keep earlier blocks and their scroll positions.
function commitLine(reply, state, line) {
	if (state.code) {
		if (line.trim() === "```") {
			state.code = null;
			return;
		}
		const { pre, diff } = state.code;
		if (diff) pre.append(diffText(line));
		else pre.append((pre.childNodes.length ? "\n" : "") + line);
		return;
	}
	if (state.table && line.includes("|")) {
		state.table.append(tableRow(cells(line), "td"));
		return;
	}
	state.table = null;
	const header = state.header;
	state.header = null;
	if (
		header &&
		line.includes("|") &&
		cells(line).every((c) => /^:?-+:?$/.test(c))
	) {
		const wrap = element("div");
		wrap.className = "scroll-table";
		state.table = element("table");
		state.table.append(tableRow(header, "th"));
		wrap.append(state.table);
		reply.lastChild.replaceWith(wrap);
		return;
	}
	const fence = /^```([^`]*)$/.exec(line);
	if (fence) {
		const lang = fence[1].trim();
		const box = element("section");
		box.className = "code-block";
		const bar = element("header", lang || "Code");
		const pre = element("pre");
		const diff = lang === "diff" || lang === "patch";
		bar.append(
			copyButton(() =>
				diff ? pre.textContent.replace(/\n$/, "") : pre.textContent,
			),
		);
		box.append(bar, pre);
		reply.append(box);
		state.code = { pre, diff };
		return;
	}
	if (line.includes("|")) state.header = cells(line);
	reply.append(block(line));
}

export function updateReply(reply, text, writing) {
	let state = streams.get(reply);
	if (!state || !text.startsWith(state.text)) {
		reply.replaceChildren();
		state = { text: "", offset: 0 };
	}
	const delta = text.slice(state.text.length);
	state.text = text;
	if (
		writing &&
		state.tail?.className === "plain-line" &&
		!/[`*[\]\r\n]/.test(delta)
	) {
		state.tail.firstChild.appendData(delta);
		return;
	}
	state.tail?.remove();
	state.tail = null;
	let end = text.indexOf("\n", state.offset);
	while (end !== -1) {
		commitLine(reply, state, text.slice(state.offset, end).replace(/\r$/, ""));
		state.offset = end + 1;
		end = text.indexOf("\n", state.offset);
	}
	const last = text.slice(state.offset);
	if (!writing) {
		if (last) commitLine(reply, state, last);
		reply.append(copyButton(() => text));
		streams.delete(reply);
		return;
	}
	streams.set(reply, state);
	if (!last) return;
	if (state.code) {
		const { pre, diff } = state.code;
		const tail = element(
			"span",
			(!diff && pre.childNodes.length ? "\n" : "") + last,
		);
		if (diff && /^[+-]/.test(last))
			tail.className = last.startsWith("+") ? "addition" : "deletion";
		pre.append(tail);
		state.tail = tail;
	} else if (state.table && last.includes("|")) {
		state.tail = tableRow(cells(last), "td");
		state.table.append(state.tail);
	} else {
		state.tail = block(last);
		if (!state.table && /^[\p{L}\p{N}][^`*[\]]*$/u.test(last))
			state.tail.className = "plain-line";
		reply.append(state.tail);
	}
}
export function formattedReply(text, writing = false) {
	const result = element("div");
	result.className = "reply";
	updateReply(result, text, writing);
	return result;
}
