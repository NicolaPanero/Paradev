import type { ForkAutomationSourceKind } from "@superset/shared/fork-integrations";
import {
	type ForkTasksSearch,
	forkTasksSearch,
} from "../../../../utils/forkRouteSearch";
import { FORK_AUTOMATION_SOURCES } from "../forkAutomationTemplates";

const TABS = ["activity", "flows", "history", "settings"] as const;
export type ForkFlowsTab = (typeof TABS)[number];

/** Where the page is. The Jira filters are those of a flow made from a search. */
export interface ForkFlowsSearch extends ForkTasksSearch {
	tab?: ForkFlowsTab;
	/** The run to show. */
	run?: string;
	/** The automation in the form: an ID, or "new". */
	edit?: string;
	/** What a new flow starts from. */
	start?: ForkAutomationSourceKind;
	/** The automation whose runs, or whose start panel, the tab shows. */
	rule?: string;
	/** The bot that a new automation wakes up. */
	bot?: string;
	search?: string;
}

const text = (value: unknown) =>
	typeof value === "string" && value ? value.slice(0, 200) : undefined;

export function forkFlowsSearch(
	search: Record<string, unknown>,
): ForkFlowsSearch {
	return {
		...forkTasksSearch(search),
		tab: TABS.find((tab) => tab === search.tab),
		run: text(search.run),
		edit: text(search.edit),
		start: FORK_AUTOMATION_SOURCES.find(({ kind }) => kind === search.start)
			?.kind,
		rule: text(search.rule),
		bot: text(search.bot),
		search: text(search.search),
	};
}
