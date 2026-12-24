import { diffText, formattedReply } from "./message.js";

export function planView(item, node) {
	const entries = item.entries ?? [];
	const done = entries.filter((entry) => entry.status === "completed").length;
	const plan = node(
		"details",
		{ class: "plan", open: !entries.length || done < entries.length },
		node(
			"summary",
			{},
			item.title || "Plan",
			entries.length ? ` · ${done}/${entries.length}` : "",
		),
	);
	if (item.markdown) plan.append(formattedReply(item.markdown));
	for (const entry of entries) {
		const mark = { completed: "✓", in_progress: "◉", pending: "○" }[
			entry.status
		];
		plan.append(
			node(
				"div",
				{ "data-step": entry.status },
				node("span", { "aria-label": entry.status.replaceAll("_", " ") }, mark),
				entry.text,
			),
		);
	}
	return plan;
}

export function toolDetails(parts, node) {
	return parts.map((part) => {
		if (part.type === "diff") {
			const lines = (text, prefix) =>
				text.split("\n").map((line) => prefix + line);
			const patch = [
				...(part.oldText == null ? [] : lines(part.oldText, "-")),
				...(part.deleted ? [] : lines(part.newText, "+")),
			].join("\n");
			return node(
				"details",
				{ class: "code-change" },
				node("summary", {}, part.path),
				node("pre", {}, diffText(patch)),
			);
		}
		return node(
			"pre",
			{},
			part.type === "terminal"
				? [
						part.command,
						part.output,
						part.exitCode == null ? "" : `Exit ${part.exitCode}`,
					]
						.filter(Boolean)
						.join("\n")
				: (part.text ?? ""),
		);
	});
}

export function questionForm(item, node, respond) {
	const fields =
		item.form?.fields ??
		item.questions.map((q) => ({
			id: q.id,
			title: q.prompt,
			required: true,
			input: q.allowMultiple ? "multi" : "single",
			options: q.options.map((option) => ({
				value: option.id,
				label: option.label,
			})),
		}));
	const form = node("form", { class: "questions" });
	if (item.form?.message) form.append(node("div", {}, item.form.message));
	const readers = fields.map((field, index) => {
		const set = node(
			"fieldset",
			{},
			node("legend", {}, field.title || field.id),
			field.description ? node("small", {}, field.description) : null,
		);
		form.append(set);
		const options =
			field.input === "boolean"
				? [
						{ value: "true", label: "Yes" },
						{ value: "false", label: "No" },
					]
				: field.options;
		if (options?.length) {
			const multi = field.input === "multi";
			const inputs = options.map((option) => {
				const input = node("input", {
					type: multi ? "checkbox" : "radio",
					name: `choice-${index}`,
					value: option.value,
				});
				set.append(
					node(
						"label",
						{},
						input,
						node(
							"span",
							{},
							option.label,
							option.description ? node("small", {}, option.description) : null,
						),
					),
				);
				return input;
			});
			return () => {
				const values = inputs
					.filter((input) => input.checked)
					.map((input) => input.value);
				if (field.required && !values.length) {
					inputs[0].focus();
					return null;
				}
				return multi ? values : (values[0] ?? "");
			};
		}
		const numeric = ["integer", "number"].includes(field.input);
		const input = node("input", {
			type: numeric ? "number" : "text",
			step: field.input === "integer" ? "1" : "any",
			required: field.required,
			"aria-label": field.title || field.id,
		});
		set.append(input);
		return () => {
			const value = input.value.trim();
			if (field.required && !value) {
				input.focus();
				return null;
			}
			return value;
		};
	});
	const warning = node("small", { role: "alert" });
	form.append(
		warning,
		node(
			"div",
			{ class: "sheet-actions" },
			node("button", { type: "submit" }, "Submit"),
			node(
				"button",
				{ type: "button", onclick: () => respond({ type: "decline" }) },
				"Skip",
			),
		),
	);
	form.onsubmit = (event) => {
		event.preventDefault();
		const filled = [];
		for (const [i, read] of readers.entries()) {
			const answer = read();
			if (answer === null) {
				warning.textContent = "Answer each required question.";
				return;
			}
			if (answer.length) filled.push([fields[i].id, answer]);
		}
		respond(
			item.form
				? { type: "form", values: Object.fromEntries(filled) }
				: {
						type: "option",
						optionId: "cursor-answers",
						answers: filled.map(([questionId, value]) => ({
							questionId,
							selectedOptionIds: Array.isArray(value) ? value : [value],
						})),
					},
		);
	};
	return form;
}

export function patchView(status, node, readPatch) {
	const rows = [];
	for (const [key, category, label] of [
		["unstaged", "unstaged", "Unstaged"],
		["staged", "staged", "Staged"],
		["againstBase", "against-base", "Branch changes"],
	]) {
		for (const file of status[key] ?? []) {
			const summary = node(
				"summary",
				{},
				node(
					"span",
					{},
					file.path,
					node("small", {}, `${label} · ${file.status}`),
				),
				file.additions != null
					? node("span", { class: "addition" }, `+${file.additions}`)
					: null,
				file.deletions != null
					? node("span", { class: "deletion" }, `−${file.deletions}`)
					: null,
			);
			const details = node("details", { class: "code-change" }, summary);
			let loaded = false;
			details.ontoggle = async () => {
				if (!details.open || loaded) return;
				loaded = true;
				const body = node("pre", {}, "Loading changes…");
				details.replaceChildren(summary, body);
				try {
					const paths = [file.oldPath, file.path]
						.filter(Boolean)
						.map((path) => `:(literal)${path}`);
					const { patch } = await readPatch({
						category,
						paths,
						untrackedPaths:
							file.status === "untracked" ? [file.path] : undefined,
					});
					if (!details.isConnected) return;
					body.replaceChildren(patch ? diffText(patch) : "No patch available.");
				} catch (error) {
					loaded = false;
					body.textContent = error.message;
				}
			};
			rows.push(details);
		}
	}
	if (rows.length === 1) rows[0].open = true;
	return rows.length ? rows : [node("p", { class: "hint" }, "No changes")];
}
