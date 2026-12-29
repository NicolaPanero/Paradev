import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

export type ForkAutomationSourceKind =
	| "sentry"
	| "jira"
	| "manual"
	| "pr_comments"
	| "ci_failure"
	| "schedule";

interface ForkRunTemplate {
	prompt: string;
	retryLimit: number;
	targetLimit: number | null;
}

export const FORK_AUTOMATION_SOURCES: {
	kind: ForkAutomationSourceKind;
	label: MessageDescriptor;
	description: MessageDescriptor;
}[] = [
	{
		kind: "sentry",
		label: msg({ message: "New Sentry error" }),
		description: msg({
			message: "Each new error that matches your filters.",
		}),
	},
	{
		kind: "jira",
		label: msg({ message: "New Jira issue" }),
		description: msg({
			message: "Each issue that starts to match your filters.",
		}),
	},
	{
		kind: "manual",
		label: msg({ message: "By hand" }),
		description: msg({
			message: "You write the problem and start it when you want.",
		}),
	},
	{
		kind: "pr_comments",
		label: msg({ message: "Pull request comments" }),
		description: msg({
			message:
				"New review comments on a pull request linked to a workspace of the project run the agent in that workspace.",
		}),
	},
	{
		kind: "ci_failure",
		label: msg({ message: "Failed checks" }),
		description: msg({
			message:
				"Failed checks on a linked pull request run the agent in its workspace, once per commit.",
		}),
	},
	{
		kind: "schedule",
		label: msg({ message: "Schedule" }),
		description: msg({
			message: "Runs on the chosen days at the chosen time in a new workspace.",
		}),
	},
];

const TRIAGE =
	"Read the problem and the code it concerns. Write a short analysis: what goes wrong and why, where the change goes, the risks, and the questions that must be answered before work starts. Propose a step-by-step plan. Do not change the code.";

/** What a bot does with an event until the user writes something else. */
export const FORK_BOT_PROMPT = "Handle this event as your role says.";

/** What a single run does until the user writes something else. */
export const FORK_RUN_TEMPLATES: Record<
	ForkAutomationSourceKind,
	ForkRunTemplate
> = {
	sentry: { prompt: TRIAGE, retryLimit: 3, targetLimit: null },
	manual: { prompt: TRIAGE, retryLimit: 3, targetLimit: null },
	jira: {
		prompt:
			"Read the Jira issue and the code it concerns. Write a short analysis: what the issue asks for, where the change goes, the risks, and the questions that must be answered before work starts. Propose a step-by-step plan. Do not change the code, do not comment on the Jira issue and do not change its status.",
		retryLimit: 3,
		targetLimit: null,
	},
	pr_comments: {
		prompt:
			"Review comments were added to this pull request. For each comment, decide if a change is needed. Make the needed changes, run the relevant tests, and commit with a clear message. Do not push and do not reply to the comments: list in your final message what you changed and which comments need an answer from a person.",
		retryLimit: 2,
		targetLimit: 5,
	},
	ci_failure: {
		prompt:
			"Checks failed on this pull request. Find the cause from the check output and the recent changes. If the cause is in this branch, fix it, run the failing checks locally when possible, and commit. If the failure is not caused by this branch (flaky test, infrastructure), do not change the code and explain why in your final message. Do not push.",
		retryLimit: 2,
		targetLimit: 2,
	},
	schedule: {
		prompt:
			"Write DIGEST.md in the workspace root: a short summary for today of the Jira issues assigned to me that are open, the pull requests that wait for my review or have new comments, and anything blocked. Use the tools available to you to read Jira and the repository. Keep each item to one line with a link. Do not change anything else.",
		retryLimit: 2,
		targetLimit: null,
	},
};
