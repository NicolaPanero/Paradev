import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type {
	ForkFlowAction,
	ForkFlowStep,
} from "@superset/shared/fork-integrations";

export const FORK_FLOW_APPROVE_LABELS: Record<ForkFlowStep, MessageDescriptor> =
	{
		ticket: msg({ message: "Create the ticket" }),
		analyze: msg({ message: "Start the analysis" }),
		implement: msg({ message: "Make the change" }),
		verify: msg({ message: "Start the checks" }),
		pull_request: msg({ message: "Open the pull request" }),
	};

export const FORK_FLOW_ACTION_LABELS: Record<
	Exclude<ForkFlowAction, "approve" | "merge" | "changes" | "discard">,
	MessageDescriptor
> = {
	approve_all: msg({ message: "Approve everything up to the pull request" }),
	retry: msg({ message: "Try again" }),
	continue: msg({ message: "Go on anyway" }),
	skip: msg({ message: "Go on without a ticket" }),
	complete: msg({ message: "Close as done" }),
};
