import {
	FORK_FLOW_PRESETS,
	type ForkFlowReport,
	type ForkFlowRunView,
	type ForkSentryIssue,
} from "@superset/shared/fork-integrations";

const report: ForkFlowReport = {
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
	message: "",
};

const issue: ForkSentryIssue = {
	id: "4501",
	shortId: "PORTAL-7K",
	title: "TypeError: Cannot read properties of null (reading 'departure')",
	culprit: "BookingSummary.formatDates",
	url: "https://acme.sentry.io/issues/4501/",
	level: "error",
	count: 128,
	userCount: 41,
	firstSeen: "2026-10-05T08:12:00Z",
	lastSeen: "2026-10-06T07:55:00Z",
	status: "unresolved",
	substatus: "new",
	project: { id: "9", slug: "customer-portal", name: "Customer portal" },
};

const analysis: ForkFlowReport = {
	...report,
	status: "ready",
	confidence: "high",
	cause:
		"`formatDates` reads the first segment of a booking, but an open ticket has no segments until the customer picks a flight.",
	summary:
		"Return “Date to be confirmed” when the booking has no segments, and keep the current format in every other case.",
	points: [
		"`src/booking/summary.ts`: check `segments[0]` before it is read",
		"`src/booking/summary.test.ts`: add a booking without segments",
	],
	risks: [
		"The confirmation email uses the same function and shows the new text",
	],
	questions: [],
	message: "",
};

const change: ForkFlowReport = {
	...report,
	status: "done",
	summary: "The summary shows “Date to be confirmed” for an open ticket.",
	points: [
		"`formatDates` returns the text when there is no segment",
		"One new test for a booking without segments",
	],
	tests: ["`bun test src/booking`: 42 pass"],
	risks: ["The confirmation email shows the new text too"],
};

export const askTicketRun: ForkFlowRunView = {
	id: "run",
	ruleId: "sentry",
	ruleName: "Sentry · customer-portal",
	sourceKind: "sentry",
	title: "PORTAL-7K TypeError: Cannot read properties of null",
	url: issue.url,
	state: "waiting",
	step: "ticket",
	phase: null,
	reason: null,
	detail: null,
	steps: FORK_FLOW_PRESETS.approve_fix,
	ticketTarget: {
		connectionId: "jira",
		projectKey: "PORTAL",
		issueTypeId: "1",
		issueTypeName: "Bug",
		fields: {},
	},
	ticket: null,
	draft: {
		summary: "TypeError: Cannot read properties of null (PORTAL-7K)",
		description:
			"128 events and 41 users since 5 October.\n\nBookingSummary.formatDates (src/booking/summary.ts:31)",
	},
	sentry: issue,
	reports: {},
	texts: [],
	actions: ["approve", "approve_all", "skip", "discard"],
	checks: null,
	changes: null,
	pullRequest: null,
	workspaceId: null,
	terminalId: null,
	agentState: null,
	queueReason: null,
	createdAt: 1791273600000,
	updatedAt: 1791273900000,
};

const ticketed: ForkFlowRunView = {
	...askTicketRun,
	draft: null,
	ticket: {
		connectionId: "jira",
		taskId: "501",
		key: "PORTAL-501",
		title: "TypeError: Cannot read properties of null",
		url: "https://acme.atlassian.net/browse/PORTAL-501",
	},
	workspaceId: "workspace",
	terminalId: "chat",
};

export const analyzingRun: ForkFlowRunView = {
	...ticketed,
	state: "working",
	step: "analyze",
	agentState: "running",
	actions: ["discard"],
};

export const askFixRun: ForkFlowRunView = {
	...ticketed,
	step: "implement",
	reports: { analyze: analysis },
	texts: ["analyze"],
	actions: ["approve", "approve_all", "changes", "complete", "discard"],
};

export const questionRun: ForkFlowRunView = {
	...ticketed,
	state: "stopped",
	step: "analyze",
	reason: "needs_info",
	reports: {
		analyze: {
			...analysis,
			status: "needs_info",
			confidence: "medium",
			summary: "",
			points: [],
			risks: [],
			questions: [
				"Which text must an open ticket show: “Date to be confirmed” or nothing?",
			],
		},
	},
	actions: ["changes", "continue", "complete", "discard"],
};

export const failedCheckRun: ForkFlowRunView = {
	...ticketed,
	state: "stopped",
	step: "verify",
	phase: "check",
	reason: "check_failed",
	reports: { analyze: analysis, implement: change },
	texts: ["analyze", "implement"],
	checks: {
		command: "bun test",
		ok: false,
		output:
			"src/booking/email.test.ts:\n✗ the email shows the departure date\n\n41 pass, 1 fail",
		repairs: 3,
	},
	actions: ["retry", "changes", "continue", "complete", "discard"],
};

export const readyRun: ForkFlowRunView = {
	...ticketed,
	state: "ready",
	step: "pull_request",
	reports: {
		analyze: analysis,
		implement: change,
		review: {
			...report,
			status: "approved",
			summary: "The change fixes the cause and keeps the other formats.",
			findings: [
				{
					blocking: false,
					text: "The new text has no translation in Spanish",
					file: "src/booking/summary.ts",
					line: 34,
				},
			],
		},
	},
	texts: ["analyze", "implement", "review"],
	checks: { command: "bun test", ok: true, output: "", repairs: 1 },
	changes: {
		base: "a1",
		head: "c3",
		files: [
			{ path: "src/booking/summary.ts", added: 6, removed: 2 },
			{ path: "src/booking/summary.test.ts", added: 18, removed: 0 },
		],
		more: 0,
	},
	pullRequest: {
		connectionId: "bitbucket",
		repository: {
			provider: "bitbucket",
			host: "bitbucket.org",
			owner: "acme",
			name: "customer-portal",
		},
		number: 812,
		url: "https://bitbucket.org/acme/customer-portal/pull-requests/812",
		state: "open",
		headCommit: "c3",
		isDraft: false,
		mergeMethods: ["merge_commit", "squash"],
		defaultMergeMethod: "squash",
	},
	actions: ["merge", "changes", "complete", "discard"],
};

export const doneRun: ForkFlowRunView = {
	...readyRun,
	state: "done",
	pullRequest: readyRun.pullRequest && {
		...readyRun.pullRequest,
		state: "merged",
	},
	actions: [],
};
