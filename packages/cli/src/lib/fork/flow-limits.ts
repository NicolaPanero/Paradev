import { CLIError, camelToKebab } from "@superset/cli-framework";
import {
	type ForkAutomationSourceKind,
	forkNeedsProject,
} from "@superset/shared/fork-integrations";
import type { FlowWords } from "./flow-options";

interface AutomationShape {
	kind: ForkAutomationSourceKind;
	hasBot: boolean;
	isFlow: boolean;
}

/** The options that only some automations use. The app hides them for the others. */
const LIMITS: {
	words: (keyof FlowWords)[];
	users: string;
	fits: (automation: AutomationShape) => boolean;
}[] = [
	{
		words: ["when", "timezone", "late"],
		users: "a schedule",
		fits: ({ kind }) => kind === "schedule",
	},
	{
		words: ["jql", "again"],
		users: "a jira trigger",
		fits: ({ kind }) => kind === "jira",
	},
	{
		words: ["sentryProject", "sentryEnvironment", "sentryQuery"],
		users: "a sentry trigger",
		fits: ({ kind }) => kind === "sentry",
	},
	{
		words: ["pullRequestLimit"],
		users: "a pr-comments or failed-checks trigger",
		fits: ({ kind }) => forkNeedsProject(kind),
	},
	{
		words: ["tag"],
		users: "an automation that makes workspaces",
		fits: ({ kind, hasBot }) => !hasBot && !forkNeedsProject(kind),
	},
	{
		words: [
			"agent",
			"model",
			"effort",
			"ultracode",
			"account",
			"check",
			"launchTries",
		],
		users: "an automation without a bot",
		fits: ({ hasBot }) => !hasBot,
	},
	{
		words: ["jiraStatus"],
		users: "a jira trigger, or a flow that files a ticket",
		fits: ({ kind, hasBot, isFlow }) => !hasBot && (kind === "jira" || isFlow),
	},
	{
		words: ["ticketProject", "ticketType", "ticketField", "ticketConnection"],
		users: "a flow that does not start from Jira",
		fits: ({ kind, isFlow }) => isFlow && kind !== "jira",
	},
	{
		words: [
			"step",
			"implementAgent",
			"implementPrompt",
			"reviewAgent",
			"reviewPrompt",
			"checkTries",
			"targetBranch",
			"draft",
		],
		users: "a flow",
		fits: ({ isFlow }) => isFlow,
	},
];

/** Whether the option asks for something, and does not only take it away. */
const asks = (value: unknown): boolean =>
	Array.isArray(value)
		? value.some(asks)
		: value != null && value !== false && value !== "none";

/** An option that this automation would drop without a word is an error. */
export function refuseUnusedOptions(
	words: FlowWords,
	automation: AutomationShape,
): void {
	for (const limit of LIMITS) {
		const unused = limit.words.find((word) => asks(words[word]));
		if (unused && !limit.fits(automation))
			throw new CLIError(
				`--${camelToKebab(unused)} does nothing here`,
				`Leave it out: it is only for ${limit.users}`,
			);
	}
}
