import {
	type ForkBot,
	type ForkBotDetail,
	forkBotNeedsUser,
} from "@superset/shared/fork-integrations";
import { formatISO } from "date-fns";
import type { AccountLabels } from "./agent-choice";
import { triggerOf } from "./flow-options";
import { agentView } from "./flow-view";
import type { HostLists } from "./host-lists";
import { scheduleWords } from "./schedule-words";

const EVENTS = 10;

export function botSummary(bot: ForkBot) {
	return {
		id: bot.id,
		name: bot.name,
		state: bot.state,
		waitsForUser: forkBotNeedsUser(bot),
		workingOn: bot.workingOn ?? undefined,
		pausedBecause: bot.pausedReason ?? undefined,
		automations: bot.automations.length,
	};
}

export function botDetails(
	bot: ForkBotDetail,
	lists: HostLists,
	accounts: AccountLabels,
	userMustDo: string[],
) {
	const projectNames = (ids: string[] = []) =>
		ids.map(
			(id) => lists.projects.find((project) => project.id === id)?.name ?? id,
		);
	return {
		...botSummary(bot),
		...(userMustDo.length ? { waitsForUser: true, userMustDo } : {}),
		role: bot.role,
		profile: bot.profile ?? "developer",
		agent: agentView(lists, accounts, bot.agent),
		worker: bot.worker
			? agentView(lists, accounts, bot.worker)
			: "the bot's own",
		projects: projectNames(bot.projectIds),
		readOnlyProjects: projectNames(bot.readOnlyProjects),
		language: bot.language ?? "default",
		limits: {
			wakes: bot.maxWakes,
			wakesToday: bot.wakesToday,
			agentsAtOnce: bot.maxWork,
			...(bot.profile === "full"
				? {}
				: {
						workspaces: bot.maxDelegations,
						requests: bot.maxRequests,
						requestsToday: bot.requestsToday,
						minutes: bot.maxMinutes,
					}),
		},
		automations: bot.automations.map((automation) => ({
			id: automation.id,
			name: automation.name,
			on: automation.enabled,
			trigger: triggerOf(automation.sourceKind),
			when: automation.schedule?.entries.map(scheduleWords),
		})),
		questions: bot.questions.map(({ id, question, options }) => ({
			id,
			question,
			options,
		})),
		// Only the user can allow these, in the app.
		waitForApproval: bot.approvals?.map(({ title, projectName }) => ({
			title,
			project: projectName,
		})),
		work: [...bot.work, ...bot.pastWork.slice(0, EVENTS)].map((item) => ({
			id: item.id,
			title: item.title,
			state: item.state,
			project: item.projectName ?? undefined,
			summary: item.summary ?? undefined,
			workspaceId: item.workspaceId ?? undefined,
			terminalId: item.terminalId ?? undefined,
		})),
		events: bot.events.slice(0, EVENTS).map((event) => ({
			id: event.id,
			source: triggerOf(event.source),
			title: event.title,
			state: event.state,
			error: event.error ?? undefined,
			at: formatISO(event.createdAt),
		})),
		lastReply: bot.lastReply ?? undefined,
		workspaceId: bot.workspaceId ?? undefined,
		terminalId: bot.terminalId ?? undefined,
	};
}
