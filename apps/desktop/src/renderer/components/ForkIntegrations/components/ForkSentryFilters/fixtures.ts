import {
	FORK_INTEGRATIONS_VERSION,
	FORK_SENTRY_DEFAULT_SEARCH,
	type ForkSentryIssue,
	type ForkSentryProject,
	type ForkSentrySearch,
	type ForkSentryView,
} from "@superset/shared/fork-integrations";
import { QueryClient } from "@tanstack/react-query";
import type { ForkSentryPreviewData } from "./components/ForkSentryPreview/ForkSentryPreview";
import { forkSentrySearchKey } from "./hooks/useForkSentryData";

const portal: ForkSentryProject = {
	id: "1",
	slug: "customer-portal",
	name: "Customer portal",
	platform: "javascript-react",
	environments: ["production", "staging"],
};
const projects: ForkSentryProject[] = [
	portal,
	{
		id: "2",
		slug: "billing-api",
		name: "Billing API",
		platform: "java-spring",
		environments: ["production", "billing-test"],
	},
];
const views: ForkSentryView[] = [
	{
		id: "11",
		name: "Checkout problems",
		query: "is:unresolved checkout",
		projects: ["customer-portal"],
		environments: ["production"],
		mine: true,
	},
	{
		id: "12",
		name: "High priority",
		query: "is:unresolved issue.priority:[high, medium]",
		projects: [],
		environments: [],
		mine: false,
	},
];

function issue(id: number, title: string, count: number): ForkSentryIssue {
	return {
		id: String(id),
		shortId: `CUSTOMER-PORTAL-${id}`,
		title,
		culprit: "src/checkout/total.ts",
		url: `https://acme.sentry.io/issues/${id}/`,
		level: "error",
		count,
		userCount: 1,
		firstSeen: "2026-12-18T12:00:00.000Z",
		lastSeen: "2026-12-22T12:00:00.000Z",
		status: "unresolved",
		substatus: "new",
		project: { id: portal.id, slug: portal.slug, name: portal.name },
	};
}

export const fewErrors: ForkSentryPreviewData = {
	items: [
		issue(
			42,
			"TypeError: Cannot read properties of undefined (reading 'total')",
			18,
		),
		issue(
			41,
			"InvoiceNotFoundException: No invoice with number 2026-004417 for the customer in this billing period, and the archive has no copy of it",
			1,
		),
	],
	total: 2,
	more: false,
	week: 1,
};

export const portalSearch: ForkSentrySearch = {
	...FORK_SENTRY_DEFAULT_SEARCH,
	projects: ["customer-portal"],
	environments: ["production"],
};
export const writtenSearch: ForkSentrySearch = {
	...portalSearch,
	query: 'is:unresolved release:"portal@2.*" !message:"*timeout*"',
	filters: null,
};

export function forkSentryStoryClient() {
	const client = new QueryClient();
	const base = ["fork-integrations", null];
	client.setQueryData([...base, "connections"], {
		version: FORK_INTEGRATIONS_VERSION,
	});
	client.setQueryData([...base, "sentry-projects", "sentry"], projects);
	client.setQueryData([...base, "sentry-views", "sentry"], views);
	for (const search of [portalSearch, writtenSearch])
		client.setQueryData(
			[...base, "sentry-preview", "sentry", forkSentrySearchKey(search)],
			fewErrors,
		);
	return client;
}
