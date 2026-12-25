import type { ForkBotDetail } from "@superset/shared/fork-integrations";
import { forkAutomationStoryClient } from "../ForkFlows/fixtures";

const NOW = Date.UTC(2026, 11, 24, 9, 0);
const MINUTE = 60_000;
export const FORK_BOTS_NOW = NOW;

/** A bot that already worked and has nothing to do. */
export const freeBot: ForkBotDetail = {
	id: "ada",
	name: "Ada",
	face: "4",
	role: "You look after the errors of my projects.",
	agent: { agent: "claude" },
	worker: null,
	projectIds: ["portal"],
	language: null,
	maxWakes: 40,
	maxWork: 3,
	state: "idle",
	paused: false,
	pausedReason: null,
	workingOn: null,
	limitResetsAt: null,
	workspaceId: "home-ada",
	terminalId: "chat-ada",
	lastReply:
		"I read **PORTAL-1F**: the date is empty for bookings made by phone.\n\n- An agent fixes it now, with a test.\n- 14 users saw the error since yesterday.",
	lastActiveAt: NOW - 12 * MINUTE,
	context: { used: 38_000, size: 1_000_000 },
	freshChat: false,
	wakesToday: 6,
	queued: 0,
	retryAt: null,
	failed: 0,
	questions: [],
	work: [
		{
			id: "work-1",
			title: "Fix the empty date in the booking page",
			projectId: "portal",
			projectName: "Customer portal",
			workspaceId: "w-1",
			terminalId: "t-1",
			branch: "bot/fix-the-empty-date-1f2e3d",
			state: "working",
			summary: null,
			createdAt: NOW - 11 * MINUTE,
			updatedAt: NOW - 11 * MINUTE,
		},
	],
	automations: [
		{ id: "errors", name: "New errors", sourceKind: "sentry", enabled: true },
		{ id: "triage", name: "Support", sourceKind: "jira", enabled: false },
	],
	events: [
		{
			id: "event-2",
			source: "sentry",
			title: "PORTAL-1F · TypeError: date is null",
			url: "https://sentry.example/issues/1",
			state: "done",
			manual: false,
			ruleName: "New errors",
			error: null,
			createdAt: NOW - 15 * MINUTE,
			updatedAt: NOW - 12 * MINUTE,
		},
		{
			id: "event-1",
			source: "message",
			title: "Look at the booking page first",
			url: null,
			state: "done",
			manual: true,
			ruleName: null,
			error: null,
			createdAt: NOW - 60 * MINUTE,
			updatedAt: NOW - 55 * MINUTE,
		},
	],
	pastWork: [
		{
			id: "work-0",
			title: "Retry the payment call",
			projectId: "portal",
			projectName: "Customer portal",
			workspaceId: "w-0",
			terminalId: "t-0",
			branch: "bot/retry-the-payment-call-aa11bb",
			state: "finished",
			summary: "The call is tried again twice, with a test. Tests pass.",
			createdAt: NOW - 300 * MINUTE,
			updatedAt: NOW - 240 * MINUTE,
		},
	],
	createdAt: NOW - 5 * 24 * 60 * MINUTE,
};

/** A bot that works, asks and has an event that went wrong. */
export const askingBot: ForkBotDetail = {
	...freeBot,
	id: "grace",
	name: "Grace",
	face: "11",
	role: "You look after my open pull requests.",
	state: "working",
	workingOn: "Comments on #212 Export the bookings",
	queued: 2,
	failed: 1,
	questions: [
		{
			id: "question-1",
			question:
				"On #212 a reviewer asks for a new column in the export. Do you want it in this pull request?",
			options: ["Yes, in this one", "No, in another one"],
			createdAt: NOW - 4 * MINUTE,
		},
	],
	events: [
		...freeBot.events,
		{
			id: "event-3",
			source: "ci_failure",
			title: "Failed checks on #209 Move the logs",
			url: "https://github.example/pull/209",
			state: "failed",
			manual: false,
			ruleName: "My pull requests",
			error: "The turn was cut off before it ended.",
			createdAt: NOW - 90 * MINUTE,
			updatedAt: NOW - 80 * MINUTE,
		},
	],
};

export const pausedBot: ForkBotDetail = {
	...freeBot,
	id: "linus",
	name: "Linus",
	face: "7",
	state: "paused",
	paused: true,
	pausedReason: "Claude is not signed in on this computer",
	queued: 3,
	work: [],
	pastWork: [],
	automations: [],
	lastReply: null,
	context: null,
};

/** A host with the given bots, for stories. */
export function forkBotStoryClient(
	bots: ForkBotDetail[] = [freeBot, askingBot, pausedBot],
) {
	const client = forkAutomationStoryClient({ bots });
	const base = ["fork-integrations", null];
	for (const bot of bots) {
		client.setQueryData([...base, "bots", bot.id], bot);
		client.setQueryData([...base, "bot-memory", bot.id], {
			path: `/home/me/sessions/${bot.id}/MEMORY.md`,
			text: "# What I remember\n\n- Bookings by phone have no date.\n- Marta decides about the payments.\n",
			revision: "1",
		});
	}
	return client;
}
