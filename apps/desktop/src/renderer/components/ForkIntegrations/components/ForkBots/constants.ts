import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type {
	ForkBotEventState,
	ForkBotState,
	ForkBotWorkState,
} from "@superset/shared/fork-integrations";

export const FORK_BOT_STATES: Record<
	ForkBotState,
	{ label: MessageDescriptor; dot: string }
> = {
	idle: {
		label: msg({ message: "Free", context: "bot" }),
		dot: "bg-success",
	},
	starting: { label: msg({ message: "Starting" }), dot: "bg-primary" },
	working: { label: msg({ message: "At work" }), dot: "bg-primary" },
	needs_input: { label: msg({ message: "Waits for you" }), dot: "bg-warning" },
	limited: {
		label: msg({ message: "Its account reached a usage limit" }),
		dot: "bg-warning",
	},
	request_limit: {
		label: msg({ message: "It used its model requests for today" }),
		dot: "bg-warning",
	},
	daily_limit: {
		label: msg({ message: "Daily wake-up limit reached" }),
		dot: "bg-warning",
	},
	paused: {
		label: msg({ message: "Paused" }),
		dot: "bg-muted-foreground/60",
	},
};

export const FORK_BOT_EVENT_STATES: Record<
	ForkBotEventState,
	{ label: MessageDescriptor; tone: string }
> = {
	queued: {
		label: msg({ message: "Queued" }),
		tone: "bg-warning/15 text-warning",
	},
	delivered: {
		label: msg({ message: "In progress" }),
		tone: "bg-primary/10 text-primary",
	},
	done: {
		label: msg({ message: "Done" }),
		tone: "bg-muted text-muted-foreground",
	},
	failed: {
		label: msg({ message: "Failed" }),
		tone: "bg-destructive/15 text-destructive",
	},
	cancelled: {
		label: msg({ message: "Cancelled" }),
		tone: "bg-muted text-muted-foreground",
	},
};

export const FORK_BOT_WORK_STATES: Record<
	ForkBotWorkState,
	{ label: MessageDescriptor; tone: string }
> = {
	starting: {
		label: msg({ message: "Starting" }),
		tone: "bg-primary/10 text-primary",
	},
	working: {
		label: msg({ message: "In progress" }),
		tone: "bg-primary/10 text-primary",
	},
	needs_input: {
		label: msg({ message: "Waits for you" }),
		tone: "bg-warning/15 text-warning",
	},
	limited: {
		label: msg({ message: "Usage limit" }),
		tone: "bg-warning/15 text-warning",
	},
	finished: {
		label: msg({ message: "Done" }),
		tone: "bg-success/15 text-success",
	},
	failed: {
		label: msg({ message: "Failed" }),
		tone: "bg-destructive/15 text-destructive",
	},
	closed: {
		label: msg({ message: "Closed" }),
		tone: "bg-muted text-muted-foreground",
	},
};
