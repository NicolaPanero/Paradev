import { boolean, string } from "@superset/cli-framework";

export const sentryOptions = {
	account: string().desc("Sentry account, when more than one is connected"),
	local: boolean().desc("The account is on this machine (always the case)"),
};

export const errorLine = (error: {
	shortId: string;
	level: string;
	title: string;
	count: number;
}) =>
	`${error.shortId}  ${error.level}  ${error.title}  (${error.count} events)`;
