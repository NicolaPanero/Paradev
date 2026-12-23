import { expect, test } from "bun:test";
import { forkSentryReport } from "./fork-sentry-report";

const frame = (line: number, values = {}) => ({
	filename: "src/cart.ts",
	function: "total",
	lineNo: line,
	inApp: true,
	context: [
		[line - 1, "const items = cart.items;"],
		[line, "return items.length;"],
	] as [number, string][],
	...values,
});

test("the report shows each exception with the frames of the application first", () => {
	const report = forkSentryReport({
		dateCreated: "2026-12-21T08:00:00Z",
		tags: [{ key: "environment", value: "production" }],
		entries: [
			{
				type: "exception",
				data: {
					values: [
						{ type: "TypeError", value: "items is undefined" },
						{
							type: "CartError",
							value: "Cannot total the cart",
							stacktrace: {
								frames: [
									frame(3, {
										filename: "node_modules/router.js",
										function: "handle",
										inApp: false,
									}),
									frame(12),
								],
							},
						},
					],
				},
			},
		],
	});
	expect(report).toBe(`- latest event: 2026-12-21T08:00:00Z
- environment: \`production\`

### \`CartError\`

\`\`\`
Cannot total the cart
\`\`\`

Frames of the application, newest first:

\`src/cart.ts:12\` in \`total\`
\`\`\`
  11 const items = cart.items;
> 12 return items.length;
\`\`\`

Other frames, newest first:
- \`node_modules/router.js:3\` in \`handle\`

### Caused by \`TypeError\`

\`\`\`
items is undefined
\`\`\``);
});

test("the report leaves out everything that can identify a person", () => {
	const report = forkSentryReport({
		tags: [
			{ key: "user", value: "id:private" },
			{ key: "ip", value: "private" },
			{ key: "session", value: "private" },
			{ key: "release", value: "1.2.3" },
		],
		entries: [
			{ type: "request", data: { cookies: "private", headers: ["private"] } },
			{ type: "breadcrumbs", data: { values: [{ message: "private" }] } },
			{
				type: "exception",
				data: {
					values: [
						{
							type: "Error",
							stacktrace: { frames: [frame(1, { vars: { name: "private" } })] },
						},
					],
				},
			},
		],
		...{ user: { email: "private" }, contexts: { device: "private" } },
	});
	expect(report).toContain("- release: `1.2.3`");
	expect(report).not.toContain("private");
});

test("a long stack trace is cut between blocks", () => {
	const exception = {
		type: "Error",
		value: "x".repeat(5000),
		stacktrace: {
			frames: Array.from({ length: 80 }, (_, index) =>
				frame(index + 1, {
					context: Array.from({ length: 11 }, (_, line) => [
						line,
						"y".repeat(150),
					]),
				}),
			),
		},
	};
	const report = forkSentryReport({
		entries: [
			{ type: "exception", data: { values: Array(8).fill(exception) } },
		],
	});
	expect(report.length).toBeLessThanOrEqual(12_000);
	expect((report.match(/```/g) ?? []).length % 2).toBe(0);
	expect(
		report.match(/The rest of this stack trace is in Sentry\./g),
	).toHaveLength(5);
});
