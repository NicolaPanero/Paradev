// Treat all model output as text. Never load a remote image or execute inline HTML.
function element(tag, text) {
	const el = document.createElement(tag);
	if (text !== undefined) el.textContent = text;
	return el;
}
function inline(el, text) {
	for (const part of text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g)) {
		if (part.length > 2 && part.startsWith("`") && part.endsWith("`"))
			el.append(element("code", part.slice(1, -1)));
		else if (part.length > 4 && part.startsWith("**") && part.endsWith("**"))
			el.append(element("b", part.slice(2, -2)));
		else el.append(part);
	}
}
function copyButton(text) {
	const copy = element("button", "Copy");
	copy.type = "button";
	copy.className = "copy-text";
	copy.onclick = async () => {
		try {
			await navigator.clipboard.writeText(text);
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
function codeBlock(lang, source) {
	const box = element("section");
	box.className = "code-block";
	const header = element("header", lang || "Code");
	header.append(copyButton(source));
	const pre = element("pre");
	if (lang === "diff" || lang === "patch") pre.append(diffText(source));
	else pre.textContent = source;
	box.append(header, pre);
	return box;
}
function cells(line) {
	return line
		.trim()
		.slice(1, -1)
		.split("|")
		.map((cell) => cell.trim());
}
function isRow(line) {
	return (
		line?.trim().startsWith("|") &&
		line.trim().endsWith("|") &&
		line.trim().length > 2
	);
}
export function formattedReply(text) {
	const result = element("div");
	result.className = "reply";
	const lines = text.split(/\r?\n/);
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const fence = /^```([^`]*)$/.exec(line);
		const heading = /^#{1,6}\s+(.+)/.exec(line);
		if (fence) {
			const start = ++i;
			while (i < lines.length && lines[i].trim() !== "```") i++;
			result.append(
				codeBlock(fence[1].trim(), lines.slice(start, i).join("\n")),
			);
		} else if (
			isRow(line) &&
			isRow(lines[i + 1]) &&
			cells(lines[i + 1]).every((c) => /^:?-+:?$/.test(c))
		) {
			const wrap = element("div");
			wrap.className = "scroll-table";
			const table = element("table");
			const header = i;
			do {
				const row = element("tr");
				for (const value of cells(lines[i])) {
					const cell = element(i === header ? "th" : "td");
					inline(cell, value);
					row.append(cell);
				}
				table.append(row);
				if (i === header) i++;
				if (!isRow(lines[i + 1])) break;
				i++;
			} while (i < lines.length);
			wrap.append(table);
			result.append(wrap);
		} else if (!line.trim()) {
			result.append(element("br"));
		} else {
			const block = element(heading ? "h3" : "div");
			inline(block, heading?.[1] ?? line.replace(/^[-*] /, "• "));
			result.append(block);
		}
	}
	result.append(copyButton(text));
	return result;
}
