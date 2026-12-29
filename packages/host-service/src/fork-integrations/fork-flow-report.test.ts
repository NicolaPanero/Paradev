import { expect, test } from "bun:test";
import { forkFlowMessageReport, forkFlowReport } from "./fork-flow-report";

const block = (body: string) => `\`\`\`paradev-result\n${body}\n\`\`\``;
const analysis = (values: Record<string, unknown> = {}) =>
	JSON.stringify(
		{
			step: "analyze",
			code: "c0de0001",
			status: "ready",
			confidence: "high",
			summary: "The date is null.",
			...values,
		},
		null,
		2,
	);
const expected = { kind: "analyze", code: "c0de0001" } as const;

test("reads the block of the turn and keeps the longest message without it", () => {
	const found = forkFlowReport(
		[
			"A long analysis with all the details of the problem.",
			`Done.\n\n${block(analysis({ points: ["Check the date"], confidence: "HIGH" }))}`,
		],
		expected,
	);
	expect(found?.report).toMatchObject({
		status: "ready",
		confidence: "high",
		summary: "The date is null.",
		points: ["Check the date"],
		message: "A long analysis with all the details of the problem.",
	});
});

test("a block of another turn or step is not the result", () => {
	const old = block(analysis({ code: "c0de0000" }));
	const other = block(analysis({ step: "implement" }));
	expect(forkFlowReport([old, other], expected)).toBeNull();
});

test("the last of two results counts, and has another mark", () => {
	const first = block(analysis({ status: "needs_info" }));
	const second = block(analysis());
	const before = forkFlowReport([first], expected);
	const after = forkFlowReport([first, second], expected);
	expect(before?.report.status).toBe("needs_info");
	expect(after?.report.status).toBe("ready");
	expect(after?.mark).not.toBe(before?.mark);
});

test("line breaks in a text, code blocks in a text and a last comma are fine", () => {
	const written = [
		"{",
		'  "step": "analyze",',
		'  "code": "c0de0001",',
		'  "status": "no change",',
		'  "summary": "First line',
		'second line",',
		'  "description": "See:\\n```ts\\nrun();\\n```",',
		'  "points": ["one",],',
		"}",
	].join("\n");
	expect(forkFlowReport([block(written)], expected)?.report).toMatchObject({
		status: "no_change",
		summary: "First line\nsecond line",
		description: "See:\n```ts\nrun();\n```",
		points: ["one"],
	});
});

test("findings are read as objects or as plain text", () => {
	const found = forkFlowReport(
		[
			block(
				JSON.stringify({
					step: "review",
					code: "c0de0001",
					status: "changes_needed",
					findings: [
						{ blocking: true, text: "Wrong sum", file: "a.ts", line: 3 },
						"Rename it",
						{ blocking: true },
					],
				}),
			),
		],
		{ kind: "review", code: "c0de0001" },
	);
	expect(found?.report.findings).toEqual([
		{ blocking: true, text: "Wrong sum", file: "a.ts", line: 3 },
		{ blocking: false, text: "Rename it" },
	]);
});

test("a chat without a block gives its longest message", () => {
	expect(
		forkFlowMessageReport(["Short", "The whole analysis", "Thanks"]).message,
	).toBe("The whole analysis");
});
