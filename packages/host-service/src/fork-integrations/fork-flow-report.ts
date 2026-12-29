import { createHash } from "node:crypto";
import type {
	ForkFlowFinding,
	ForkFlowReport,
	ForkFlowReportKind,
} from "@superset/shared/fork-integrations";

export const FORK_FLOW_BLOCK = "paradev-result";

const FENCED = /^[ \t]*```[^\n]*\n([\s\S]*?)\n[ \t]*```[ \t]*$/gm;
const TEXT_LIMIT = 6000;
const LINE_LIMIT = 1500;
const LIST_LIMIT = 30;

/** Agents write line breaks inside strings and commas after the last field. */
function repairJson(source: string): string {
	let result = "";
	let quoted = false;
	for (let i = 0; i < source.length; i++) {
		const char = source[i] as string;
		if (quoted && char === "\\") {
			result += char + (source[++i] ?? "");
		} else if (char === '"') {
			quoted = !quoted;
			result += char;
		} else if (quoted && char === "\n") result += "\\n";
		else if (quoted && char === "\r") continue;
		else if (quoted && char === "\t") result += "\\t";
		else if (!quoted && char === "," && /^\s*[}\]]/.test(source.slice(i + 1)))
			continue;
		else result += char;
	}
	return result;
}

function parseObject(source: string): Record<string, unknown> | null {
	for (const candidate of [source, repairJson(source)]) {
		try {
			const value: unknown = JSON.parse(candidate);
			if (value && typeof value === "object" && !Array.isArray(value))
				return value as Record<string, unknown>;
		} catch {}
	}
	return null;
}

function text(value: unknown, limit = TEXT_LIMIT): string {
	return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function lines(value: unknown): string[] {
	const items = Array.isArray(value) ? value : value ? [value] : [];
	return items
		.map((item) =>
			text(
				item && typeof item === "object"
					? (item as { text?: unknown }).text
					: item,
				LINE_LIMIT,
			),
		)
		.filter(Boolean)
		.slice(0, LIST_LIMIT);
}

function findings(value: unknown): ForkFlowFinding[] {
	if (!Array.isArray(value)) return [];
	return value
		.map((item): ForkFlowFinding => {
			const row = (
				item && typeof item === "object" ? item : { text: item }
			) as Record<string, unknown>;
			const file = text(row.file, 500);
			return {
				blocking: row.blocking === true,
				text: text(row.text, LINE_LIMIT),
				...(file ? { file } : {}),
				...(typeof row.line === "number" ? { line: row.line } : {}),
			};
		})
		.filter((finding) => finding.text)
		.slice(0, LIST_LIMIT);
}

export function forkEmptyFlowReport(message = ""): ForkFlowReport {
	return {
		status: null,
		confidence: null,
		summary: "",
		cause: "",
		points: [],
		tests: [],
		risks: [],
		questions: [],
		findings: [],
		title: "",
		description: "",
		message,
	};
}

function withoutBlocks(message: string, code: string): string {
	return message
		.replace(FENCED, (block) => (block.includes(code) ? "" : block))
		.trim();
}

function longest(messages: string[]): string {
	return messages.reduce(
		(best, message) => (message.length > best.length ? message : best),
		"",
	);
}

/** The longest message: a short answer after an analysis does not replace it. */
export function forkFlowMessageReport(messages: string[]): ForkFlowReport {
	return forkEmptyFlowReport(longest(messages));
}

/**
 * The result block an agent wrote for this turn. `code` tells it apart from the
 * blocks of earlier turns, which a chat opened again replays.
 */
export function forkFlowReport(
	messages: string[],
	expected: { kind: ForkFlowReportKind; code: string },
): { report: ForkFlowReport; mark: string } | null {
	for (const message of [...messages].reverse()) {
		for (const match of [...message.matchAll(FENCED)].reverse()) {
			const source = match[1] ?? "";
			if (!source.includes(expected.code)) continue;
			const block = parseObject(source);
			if (
				!block ||
				block.code !== expected.code ||
				text(block.step).toLowerCase() !== expected.kind
			)
				continue;
			const confidence = text(block.confidence).toLowerCase();
			return {
				mark: createHash("sha256").update(source).digest("hex").slice(0, 16),
				report: {
					status:
						text(block.status, 40)
							.toLowerCase()
							.replace(/[^a-z]+/g, "_") || null,
					confidence:
						confidence === "high" ||
						confidence === "medium" ||
						confidence === "low"
							? confidence
							: null,
					summary: text(block.summary),
					cause: text(block.cause),
					points: lines(block.points),
					tests: lines(block.tests),
					risks: lines(block.risks),
					questions: lines(block.questions),
					findings: findings(block.findings),
					title: text(block.title, 200).replace(/\s+/g, " "),
					description: text(block.description, 20_000),
					message: longest(
						messages.map((item) => withoutBlocks(item, expected.code)),
					),
				},
			};
		}
	}
	return null;
}
