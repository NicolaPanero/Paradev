import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type { ForkFlowGap } from "@superset/shared/fork-integrations";

export const FORK_SELECT =
	"h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm";

/** What is still missing before the user can save. */
export const FORK_FLOW_GAPS: Record<ForkFlowGap, MessageDescriptor> = {
	bot: msg({ message: "Choose the bot." }),
	connection: msg({ message: "Choose the account to read from." }),
	query: msg({ message: "Choose what starts it." }),
	days: msg({ message: "Choose the days." }),
	times: msg({ message: "Choose the time." }),
	interval: msg({
		message: "Use a whole number, from 5 minutes to 23 hours.",
	}),
	window: msg({ message: "The end must come after the start." }),
	project: msg({ message: "Choose the project." }),
	ticket: msg({ message: "Choose where it creates the tickets." }),
	agent: msg({ message: "Choose the agent." }),
	status: msg({ message: "Choose the Jira status to use on start." }),
	prompt: msg({ message: "Write the instructions." }),
};
