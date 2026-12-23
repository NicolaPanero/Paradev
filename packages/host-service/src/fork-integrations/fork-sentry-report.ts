interface SentryFrame {
	filename?: string | null;
	module?: string | null;
	function?: string | null;
	lineNo?: number | null;
	inApp?: boolean | null;
	context?: [number, string | null][] | null;
}
interface SentryException {
	type?: string | null;
	value?: string | null;
	stacktrace?: { frames?: SentryFrame[] | null } | null;
}
export interface SentryEvent {
	dateCreated?: string | null;
	tags?: { key: string; value: string }[] | null;
	entries?: { type: string; data?: unknown }[] | null;
}

/** The other tags and event fields can hold personal data, so they stay in Sentry. */
const TAGS = [
	"environment",
	"release",
	"level",
	"transaction",
	"runtime",
	"server_name",
];
const MAX_LENGTH = 12_000;
const MAX_FRAMES = 15;
const SHORTENED = "The rest of this stack trace is in Sentry.";

function clip(text: string, max: number): string {
	return text.length > max ? `${text.slice(0, max)}…` : text;
}

function code(text: string): string {
	return `\`${text.replaceAll("`", "'")}\``;
}

function fenced(text: string): string {
	const runs = (text.match(/`+/g) ?? []).map((run) => run.length);
	const fence = "`".repeat(Math.max(2, ...runs) + 1);
	return `${fence}\n${text}\n${fence}`;
}

function frameTitle(frame: SentryFrame): string {
	const file = frame.filename || frame.module || "unknown file";
	const module =
		file.includes("/") || file === frame.module ? "" : frame.module;
	const name = [module, frame.function].filter(Boolean).join(".");
	const place = code(frame.lineNo ? `${file}:${frame.lineNo}` : file);
	return name ? `${place} in ${code(name)}` : place;
}

function frameWithCode(frame: SentryFrame): string {
	const lines = frame.context ?? [];
	if (lines.length === 0) return frameTitle(frame);
	const width = Math.max(...lines.map(([line]) => String(line).length));
	return `${frameTitle(frame)}\n${fenced(
		lines
			.map(([line, text]) =>
				`${line === frame.lineNo ? ">" : " "} ${String(line).padStart(width)} ${clip(text ?? "", 200)}`.trimEnd(),
			)
			.join("\n"),
	)}`;
}

/** Whole blocks only, so a cut never leaves an open code block. */
function fit(blocks: string[], max: number): string {
	let text = "";
	for (const block of blocks) {
		const next = text ? `${text}\n\n${block}` : block;
		if (next.length + SHORTENED.length + 2 > max)
			return `${text}\n\n${SHORTENED}`;
		text = next;
	}
	return text;
}

function exceptionBlocks(exception: SentryException, isCause: boolean) {
	const frames = [...(exception.stacktrace?.frames ?? [])].reverse();
	const own = frames.filter((frame) => frame.inApp);
	const other = frames.filter((frame) => !frame.inApp);
	const detailed = own.length ? own : other.splice(0, 5);
	return [
		`### ${isCause ? "Caused by " : ""}${code(clip(exception.type || "Error", 200))}`,
		...(exception.value ? [fenced(clip(exception.value, 1000))] : []),
		...(detailed.length
			? [
					own.length
						? "Frames of the application, newest first:"
						: "Newest frames:",
				]
			: []),
		...detailed.slice(0, MAX_FRAMES).map(frameWithCode),
		...(other.length
			? [
					`Other frames, newest first:\n${other
						.slice(0, MAX_FRAMES)
						.map((frame) => `- ${frameTitle(frame)}`)
						.join("\n")}`,
				]
			: []),
	];
}

function entryData<T>(event: SentryEvent, type: string): T | undefined {
	return event.entries?.find((entry) => entry.type === type)?.data as
		| T
		| undefined;
}

/** The latest event as Markdown. Sentry lists the first cause of an error first. */
export function forkSentryReport(event: SentryEvent): string {
	const facts = [
		...(event.dateCreated ? [`- latest event: ${event.dateCreated}`] : []),
		...TAGS.flatMap((key) => {
			const value = event.tags?.find((tag) => tag.key === key)?.value;
			return value ? [`- ${key}: ${code(clip(value, 200))}`] : [];
		}),
	].join("\n");
	const thrown = (
		entryData<{ values?: (SentryException | null)[] | null }>(
			event,
			"exception",
		)?.values ?? []
	)
		.filter((exception) => exception !== null)
		.reverse();
	const exceptions =
		thrown.length > 5 ? [...thrown.slice(0, 2), ...thrown.slice(-3)] : thrown;
	const message = entryData<{ formatted?: string | null }>(
		event,
		"message",
	)?.formatted;
	const share = Math.floor(
		(MAX_LENGTH - facts.length) / Math.max(1, exceptions.length) - 2,
	);
	return [
		facts,
		...(message ? [fenced(clip(message, 1000))] : []),
		...exceptions.map((exception, index) =>
			fit(exceptionBlocks(exception, index > 0), share),
		),
		...(message || exceptions.length ? [] : ["This event has no stack trace."]),
	]
		.filter(Boolean)
		.join("\n\n");
}
