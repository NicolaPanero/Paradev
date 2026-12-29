import {
	FORK_SENTRY_KINDS,
	FORK_SENTRY_LEVELS,
	FORK_SENTRY_MAX_ERRORS,
	type ForkSentryIssue,
	type ForkSentrySearch,
} from "@superset/shared/fork-integrations";
import { z } from "zod";
import type {
	ForkAutomationEvent,
	ForkAutomationRule,
} from "./fork-automation-sources";
import type { ForkSentryProvider } from "./fork-sentry";

export const forkSentrySearchSchema = z.object({
	projects: z.array(z.string().min(1).max(100)).max(200),
	environments: z.array(z.string().min(1).max(100)).max(200),
	query: z.string().trim().min(1).max(4000),
	filters: z
		.object({
			kinds: z.array(z.enum(FORK_SENTRY_KINDS)).max(FORK_SENTRY_KINDS.length),
			levels: z
				.array(z.enum(FORK_SENTRY_LEVELS))
				.max(FORK_SENTRY_LEVELS.length),
			minEvents: z.number().int().min(1).max(1_000_000),
		})
		.nullable(),
}) satisfies z.ZodType<ForkSentrySearch>;

function summary(issue: ForkSentryIssue): string {
	return [
		`**${issue.shortId}** ${issue.title}`,
		"",
		...(issue.culprit ? [`- where: ${issue.culprit}`] : []),
		`- project: ${issue.project.name}`,
		`- level: ${issue.level}${issue.substatus ? ` (${issue.substatus})` : ""}`,
		`- events: ${issue.count}, users: ${issue.userCount}`,
		`- first seen: ${issue.firstSeen}`,
		`- last seen: ${issue.lastSeen}`,
		`- link: ${issue.url}`,
	].join("\n");
}

/** An error that comes back after a fix is a new event, once. */
export function forkSentryEvents(
	issues: ForkSentryIssue[],
): ForkAutomationEvent[] {
	return issues.map((issue) => {
		const key =
			issue.substatus === "regressed" ? `${issue.id}:regressed` : issue.id;
		return {
			key,
			target: issue.id,
			title: `${issue.shortId} ${issue.title}`,
			url: issue.url,
			workspaceId: null,
			occurredAt: null,
			context: summary(issue),
			items: [{ key, text: "" }],
			sentry: issue,
		};
	});
}

export async function forkReadSentryEvents(
	sentry: ForkSentryProvider,
	rule: ForkAutomationRule,
): Promise<ForkAutomationEvent[]> {
	const search = forkSentrySearchSchema.safeParse(
		rule.options.sourceConfig.sentry,
	);
	if (!search.success)
		throw new Error("Choose which Sentry errors this automation reads.");
	const issues = await sentry.search(
		rule.connectionId,
		search.data,
		FORK_SENTRY_MAX_ERRORS + 1,
	);
	// A cut list would hide old errors now and report them later as new ones.
	if (issues.length > FORK_SENTRY_MAX_ERRORS)
		throw new Error(
			`Narrow the Sentry search to at most ${FORK_SENTRY_MAX_ERRORS} errors.`,
		);
	return forkSentryEvents(issues);
}
