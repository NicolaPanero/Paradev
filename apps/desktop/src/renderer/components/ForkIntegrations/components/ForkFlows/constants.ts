import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type {
	ForkFlowPreset,
	ForkFlowReason,
	ForkFlowRunState,
	ForkFlowStep,
	ForkFlowStepMode,
} from "@superset/shared/fork-integrations";

export const FORK_FLOW_STEP_LABELS: Record<ForkFlowStep, MessageDescriptor> = {
	ticket: msg({ message: "Jira ticket" }),
	analyze: msg({ message: "Analysis" }),
	implement: msg({ message: "Code change" }),
	verify: msg({ message: "Checks and review" }),
	pull_request: msg({ message: "Pull request" }),
};

export const FORK_FLOW_MODE_LABELS: Record<
	ForkFlowStepMode,
	MessageDescriptor
> = {
	ask: msg({ message: "Asks you" }),
	auto: msg({ message: "By itself" }),
	off: msg({ message: "Skipped", context: "flow step" }),
};

export const FORK_FLOW_PRESET_TEXTS: Record<
	ForkFlowPreset,
	{ label: MessageDescriptor; description: MessageDescriptor }
> = {
	step_by_step: {
		label: msg({ message: "Step by step" }),
		description: msg({ message: "It asks you before every step." }),
	},
	approve_fix: {
		label: msg({ message: "I approve the fix" }),
		description: msg({
			message:
				"It analyses by itself and asks you before it changes the code. Then it goes on up to the pull request.",
		}),
	},
	full_auto: {
		label: msg({ message: "Do everything" }),
		description: msg({
			message:
				"It goes from the problem to the pull request. You look at the result.",
		}),
	},
};

export const FORK_FLOW_STATE_LABELS: Record<
	ForkFlowRunState,
	MessageDescriptor
> = {
	working: msg({ message: "In progress" }),
	waiting: msg({ message: "Waits for you" }),
	stopped: msg({ message: "Stopped", context: "flow" }),
	ready: msg({ message: "Ready", context: "flow" }),
	done: msg({ message: "Done" }),
	discarded: msg({ message: "Discarded" }),
};

/** What a run that waits asks, by the step that starts next. */
export const FORK_FLOW_QUESTIONS: Record<ForkFlowStep, MessageDescriptor> = {
	ticket: msg({ message: "Create this ticket?" }),
	analyze: msg({ message: "Start the analysis?" }),
	implement: msg({ message: "Is this the right fix?" }),
	verify: msg({ message: "Start the checks?" }),
	pull_request: msg({ message: "Open the pull request?" }),
};

export const FORK_FLOW_REASONS: Record<ForkFlowReason, MessageDescriptor> = {
	needs_info: msg({
		message: "The agent needs an answer before it can go on.",
	}),
	no_change: msg({
		message: "The analysis says that the code needs no change.",
	}),
	not_sure: msg({
		message:
			"The agent is not sure of the cause, so it did not change the code.",
	}),
	no_report: msg({ message: "The agent ended without a result." }),
	files_changed: msg({
		message: "The agent changed files in a step that must only read.",
	}),
	no_commits: msg({ message: "The change is not committed." }),
	not_finished: msg({ message: "The agent could not finish the change." }),
	check_failed: msg({
		message: "The check still fails after the agent's repairs.",
	}),
	review_failed: msg({ message: "The review found problems to solve first." }),
	agent_failed: msg({ message: "The agent stopped with an error." }),
	launch_failed: msg({ message: "The agent did not start." }),
	to_check: msg({
		message: "Paradev does not know how the agent ended. Look at its chat.",
	}),
	ticket_failed: msg({ message: "The Jira ticket was not created." }),
	pull_request_failed: msg({ message: "The pull request was not opened." }),
	pull_request_closed: msg({
		message: "The pull request was closed without a merge.",
	}),
};
