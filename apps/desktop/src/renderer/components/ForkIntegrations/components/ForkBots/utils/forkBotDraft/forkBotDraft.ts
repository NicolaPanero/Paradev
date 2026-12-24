import {
	FORK_BOT_LIMITS,
	type ForkBot,
	type ForkBotSettings,
} from "@superset/shared/fork-integrations";

/** What the form changes. The language comes from the app. */
export type ForkBotDraft = Omit<ForkBotSettings, "language">;

export function forkNewBot(face: string): ForkBotDraft {
	return {
		name: "",
		face,
		role: "",
		agent: { agent: "" },
		worker: null,
		projectIds: [],
		maxWakes: FORK_BOT_LIMITS.wakes.initial,
		maxWork: FORK_BOT_LIMITS.work.initial,
	};
}

export function forkDraftOfBot(bot: ForkBot): ForkBotDraft {
	const { name, face, role, agent, worker, projectIds, maxWakes, maxWork } =
		bot;
	return { name, face, role, agent, worker, projectIds, maxWakes, maxWork };
}

export type ForkBotGap = "name" | "role" | "agent";

/** The first thing that is still missing before the bot can be saved. */
export function forkBotGap(draft: ForkBotDraft): ForkBotGap | null {
	if (!draft.name.trim()) return "name";
	if (!draft.role.trim()) return "role";
	return draft.agent.agent && draft.worker?.agent !== "" ? null : "agent";
}

const within = (value: number, { min, max }: { min: number; max: number }) =>
	Math.min(max, Math.max(min, Math.round(value) || min));

export function forkBotSettings(
	draft: ForkBotDraft,
	{ language, projects }: { language: string | null; projects: string[] },
): ForkBotSettings {
	return {
		...draft,
		name: draft.name.trim(),
		role: draft.role.trim(),
		// A project that is gone would make the host refuse the bot.
		projectIds: draft.projectIds.filter((id) => projects.includes(id)),
		maxWakes: within(draft.maxWakes, FORK_BOT_LIMITS.wakes),
		maxWork: within(draft.maxWork, FORK_BOT_LIMITS.work),
		language,
	};
}
