import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type {
	ForkFlowRunView,
	ForkFlowStep,
} from "@superset/shared/fork-integrations";

/** What happens now in a run that works by itself. */
export const FORK_FLOW_WORK: Record<ForkFlowStep, MessageDescriptor> = {
	ticket: msg({ message: "Paradev creates the ticket." }),
	analyze: msg({ message: "The agent looks for the cause." }),
	implement: msg({ message: "The agent changes the code." }),
	verify: msg({ message: "Paradev runs the checks." }),
	pull_request: msg({ message: "Paradev opens the pull request." }),
};
export const FORK_FLOW_REVIEW = msg({
	message: "An agent reviews the change.",
});
export const FORK_FLOW_REPAIR = msg({
	message: "The agent repairs what the check found.",
});

/** Why the agent of a step did not start yet. */
export const FORK_FLOW_QUEUE: Record<
	NonNullable<ForkFlowRunView["queueReason"]>,
	MessageDescriptor
> = {
	paused: msg({ message: "The flow is paused. Turn it on to go on." }),
	global: msg({
		message: "It waits for a free agent: this computer is at its limit.",
	}),
	project: msg({
		message: "It waits for a free agent: this project is at its limit.",
	}),
	pending: msg({ message: "The agent starts in a moment." }),
};
