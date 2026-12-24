import {
	FORK_FLOW_PROMPTS,
	type ForkFlowReport,
	type ForkFlowReportKind,
} from "@superset/shared/fork-integrations";
import { FORK_EXTERNAL_DATA_NOTE } from "./fork-automation-sources";
import { FORK_FLOW_BLOCK } from "./fork-flow-report";

const OUTPUT_LIMIT = 6000;

const NO_OUTSIDE_WRITES =
	"Do not write to outside services, such as tickets, error trackers or databases. You may read them.";
const NOBODY_ANSWERS =
	"Nobody answers while you work. If you cannot go on without an answer, stop and put the question in the result.";

const RULES: Record<ForkFlowReportKind, string[]> = {
	analyze: [
		"This is the analysis step of a flow. A later step makes the change.",
		"Do not edit, create or delete files of the repository. Do not commit, push or open a pull request.",
		NO_OUTSIDE_WRITES,
		NOBODY_ANSWERS,
	],
	implement: [
		"Stay on the current branch, commit your work, and leave no uncommitted files.",
		"Add no co-author or AI attribution line to a commit, unless the rules of the repository ask for it.",
		"Do not push and do not open a pull request. The app does both after its own checks.",
		NO_OUTSIDE_WRITES,
		NOBODY_ANSWERS,
	],
	review: [
		"This is the review step of a flow. Do not edit files, commit, push or comment on a pull request.",
		NO_OUTSIDE_WRITES,
		NOBODY_ANSWERS,
	],
};

const FIELDS: Record<ForkFlowReportKind, Record<string, unknown>> = {
	analyze: {
		status: "ready",
		confidence: "high",
		summary:
			"The problem and the fix in two or three sentences, for a person who has not read the code.",
		cause: "The cause, with the files and the functions involved.",
		points: ["What to change, one point each."],
		risks: ["What the change could break."],
		questions: ["What you need to know."],
	},
	implement: {
		status: "done",
		summary:
			"The change in two or three sentences, for a person who has not read the code.",
		points: ["What you changed, one point each."],
		tests: ["What you ran to check it, and the result."],
		risks: ["What the change could break."],
		questions: ["What is still in doubt."],
		title: "Title of the pull request, in the style of this repository.",
		description: "Text of the pull request, in Markdown.",
	},
	review: {
		status: "approved",
		summary: "Your verdict in two or three sentences.",
		findings: [
			{
				blocking: false,
				text: "The problem and how to fix it.",
				file: "path/of/the/file",
				line: 1,
			},
		],
	},
};

const LEGEND: Record<ForkFlowReportKind, string[]> = {
	analyze: [
		'"status": "ready" when the cause is clear and the change can start, "needs_info" when you need an answer first, "no_change" when the code needs no change.',
		'"confidence": "high" only when you checked the cause in the code or in the data. If not, "medium" or "low".',
	],
	implement: [
		'"status": "done" when the change is complete and committed, "partial" or "blocked" when it is not.',
	],
	review: [
		'"status": "approved" when the change can go on, "changes_needed" when it cannot.',
		'"blocking": true only for a problem that must be fixed first, such as a wrong result, a regression, lost data or a security problem.',
	],
};

/** Asks for the block that `forkFlowReport` reads. */
export function forkFlowResultRequest(
	kind: ForkFlowReportKind,
	code: string,
	language: string | null,
): string {
	return [
		"When you finish, end your last message with this block. Fill in every field, and use [] when there is nothing to say.",
		`\`\`\`${FORK_FLOW_BLOCK}\n${JSON.stringify({ step: kind, code, ...FIELDS[kind] }, null, 2)}\n\`\`\``,
		[
			...LEGEND[kind],
			`Write the texts in ${language ?? "the language of the instructions above"}. The block must be valid JSON. Keep "step" and "code" as they are.`,
		]
			.map((line) => `- ${line}`)
			.join("\n"),
	].join("\n\n");
}

function rules(kind: ForkFlowReportKind): string {
	return RULES[kind].map((line) => `- ${line}`).join("\n");
}

function quote(note: string): string {
	return note
		.trim()
		.split("\n")
		.map((line) => `> ${line}`)
		.join("\n");
}

function reportText(title: string, report: ForkFlowReport | undefined): string {
	if (!report) return "";
	const list = (name: string, items: string[]) =>
		items.length
			? `${name}:\n${items.map((item) => `- ${item}`).join("\n")}`
			: "";
	const body = [
		report.summary,
		report.cause && `Cause: ${report.cause}`,
		list("Points", report.points),
		list("Tests", report.tests),
		list("Risks", report.risks),
		list("Questions", report.questions),
	].filter(Boolean);
	return [`## ${title}`, ...(body.length ? body : [report.message])]
		.filter(Boolean)
		.join("\n\n");
}

export interface ForkFlowTurn {
	kind: ForkFlowReportKind;
	/** The user's instructions for the step, or null for the default ones. */
	instructions: string | null;
	/** What this turn asks instead of the whole step. */
	request: string | null;
	/** What the user wrote when they approved the step. */
	note: string | null;
	/** The problem: ticket, error, details. Untrusted text. */
	data: string;
	reports: Partial<Record<ForkFlowReportKind, ForkFlowReport>>;
	/** Commit the work started from. */
	base: string | null;
	/** The chat already knows the problem and the steps before this one. */
	continued: boolean;
	code: string;
	language: string | null;
}

/** The whole text of one turn of a flow. */
export function forkFlowPrompt(turn: ForkFlowTurn): string {
	const { kind, reports } = turn;
	const intro =
		kind === "implement" && turn.continued && !turn.request
			? "The analysis is approved. Now make the change."
			: "";
	const change =
		kind === "review"
			? `The change is in the commits after ${turn.base}. See it with \`git diff ${turn.base} HEAD\`.`
			: "";
	const context = turn.continued
		? []
		: [
				turn.data && `${FORK_EXTERNAL_DATA_NOTE}\n\n${turn.data}`,
				(kind !== "analyze" || turn.request) &&
					reportText("Analysis", reports.analyze),
				(kind === "review" || turn.request) &&
					reportText("Change", reports.implement),
			];
	return [
		intro,
		turn.request && turn.continued
			? ""
			: turn.instructions?.trim() || FORK_FLOW_PROMPTS[kind],
		change,
		rules(kind),
		...context,
		turn.request,
		!turn.request && turn.note && `Note from the user:\n\n${quote(turn.note)}`,
		forkFlowResultRequest(kind, turn.code, turn.language),
	]
		.filter(Boolean)
		.join("\n\n");
}

export function forkFlowNoteRequest(
	kind: ForkFlowReportKind,
	note: string,
): string {
	return kind === "analyze"
		? `The user read your analysis and answers:\n\n${quote(note)}\n\nUpdate the analysis.`
		: `The user read your change and asks:\n\n${quote(note)}\n\nChange the code and commit it. In the result, describe the whole change of this branch, not only this request.`;
}

export const FORK_FLOW_GO_ON_REQUEST =
	"This step stopped before its end. See what is already done, then finish the step.";

export const FORK_FLOW_BLOCK_REQUEST =
	"Your last message has no result block, or the block is not valid. Do no more work: answer only with the block.";

export function forkFlowCheckRequest(command: string, output: string): string {
	return [
		`This check failed after your change:\n\n    ${command}`,
		`The end of its output:\n\n\`\`\`\n${output.slice(-OUTPUT_LIMIT)}\n\`\`\``,
		"Fix the cause and commit. Do not weaken the check or the tests to make it pass. In the result, describe the whole change, not only this fix.",
	].join("\n\n");
}

export function forkFlowCommitRequest(files: string[]): string {
	return [
		`These files are not committed:\n\n${files
			.slice(0, 50)
			.map((file) => `- ${file}`)
			.join("\n")}`,
		"Commit the files that belong to the change and put the others back as they were. In the result, describe the whole change.",
	].join("\n\n");
}

export function forkFlowFindingsNote(report: ForkFlowReport): string {
	const lines = report.findings.map(
		(finding) =>
			`${finding.file ? `${finding.file}${finding.line ? `:${finding.line}` : ""}: ` : ""}${finding.text}`,
	);
	return [report.summary, ...lines.map((line) => `- ${line}`)]
		.filter(Boolean)
		.join("\n");
}
