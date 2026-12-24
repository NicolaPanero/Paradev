import { FORK_SENTRY_SITE } from "@superset/shared/fork-integrations";

/** The page of a Sentry server where a user creates a token. */
export function forkSentryTokenPage(site: string): string {
	const url = /^https?:/i.test(site) ? URL.parse(site) : null;
	// A region of sentry.io answers the API only, the page is on the main site.
	const origin =
		url && !url.hostname.endsWith(".sentry.io") ? url.origin : FORK_SENTRY_SITE;
	return `${origin}/settings/account/api/auth-tokens/`;
}
