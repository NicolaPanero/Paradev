import {
	FORK_SENTRY_KINDS,
	FORK_SENTRY_LEVELS,
	type ForkSentryFilters,
	type ForkSentrySearch,
} from "./fork-flows";

export const FORK_SENTRY_SITE = "https://sentry.io";
/** A search that finds more errors than this is refused, never cut. */
export const FORK_SENTRY_MAX_ERRORS = 300;

const UNRESOLVED_STATES = ["ongoing", ...FORK_SENTRY_KINDS] as const;

/** Sentry refuses a list of states after `is:`, so the unwanted ones are excluded. */
function kindTerms(kinds: ForkSentryFilters["kinds"]): string[] {
	const [only] = kinds;
	if (!only) return [];
	return kinds.length === 1
		? [`is:${only}`]
		: UNRESOLVED_STATES.filter(
				(state) => !kinds.some((kind) => kind === state),
			).map((state) => `!is:${state}`);
}

function levelTerms(levels: ForkSentryFilters["levels"]): string[] {
	if (levels.length === 0) return [];
	return [
		levels.length === 1 ? `level:${levels[0]}` : `level:[${levels.join(", ")}]`,
	];
}

/** The filters in Sentry's search syntax. An empty list does not filter. */
export function forkSentryQuery(filters: ForkSentryFilters): string {
	return [
		"is:unresolved",
		...kindTerms(
			FORK_SENTRY_KINDS.filter((kind) => filters.kinds.includes(kind)),
		),
		...levelTerms(
			FORK_SENTRY_LEVELS.filter((level) => filters.levels.includes(level)),
		),
		...(filters.minEvents > 1 ? [`timesSeen:>=${filters.minEvents}`] : []),
	].join(" ");
}

export const FORK_SENTRY_DEFAULT_FILTERS: ForkSentryFilters = {
	kinds: [...FORK_SENTRY_KINDS],
	levels: ["fatal", "error"],
	minEvents: 1,
};

export const FORK_SENTRY_DEFAULT_SEARCH: ForkSentrySearch = {
	projects: [],
	environments: [],
	query: forkSentryQuery(FORK_SENTRY_DEFAULT_FILTERS),
	filters: FORK_SENTRY_DEFAULT_FILTERS,
};
