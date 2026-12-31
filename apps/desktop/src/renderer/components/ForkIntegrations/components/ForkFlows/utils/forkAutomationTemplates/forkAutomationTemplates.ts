import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type { ForkAutomationSourceKind } from "@superset/shared/fork-integrations";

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
			message: "Runs at the times you choose, each time in a new workspace.",
		}),
	},
];
