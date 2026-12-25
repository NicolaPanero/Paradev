import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type { ForkBotGap } from "../../utils/forkBotDraft";

/** What is still missing before the user can save. */
export const FORK_BOT_GAPS: Record<ForkBotGap, MessageDescriptor> = {
	name: msg({ message: "Give it a name." }),
	role: msg({ message: "Write what it does." }),
	agent: msg({ message: "Choose the agent." }),
};

/** Roles to start from. The agents read them, so they are in English. */
export const FORK_BOT_ROLES: {
	id: string;
	label: MessageDescriptor;
	role: string;
}[] = [
	{
		id: "errors",
		label: msg({ message: "Look after the errors" }),
		role: `You look after the errors of my projects.

For each new error, find out what goes wrong, why, and how many users it affects. Put errors with the same cause together.

- When the cause is clear and the fix is small, give the work to an agent. Ask it for a fix with a test, in a commit, without a push.
- When the cause is not clear or the fix is big, ask me what to do. Give me the options.
- When an error needs no fix, tell me why in one line.`,
	},
	{
		id: "pull-requests",
		label: msg({ message: "Look after the pull requests" }),
		role: `You look after my open pull requests.

When comments arrive or checks fail, find out what is needed.

- Give small and clear changes to an agent. Ask it to run the tests and to commit, without a push.
- Ask me about comments that need a decision. Propose an answer.
- When a check fails for a reason outside the pull request, tell me and change nothing.
- Never merge and never answer a reviewer for me.`,
	},
	{
		id: "summary",
		label: msg({ message: "Write a daily summary" }),
		role: `Each time the schedule wakes you up, write me a summary of my day: the open issues assigned to me, the pull requests that wait for me, and what is blocked.

Keep each item to one line with a link. Remember what you told me the last time, and put first what changed since then. Do not change anything.`,
	},
];
