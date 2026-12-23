import type { ForkSentrySearch } from "@superset/shared/fork-integrations";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useDebouncedValue } from "renderer/hooks/useDebouncedValue";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";

/** Text, so that the same search is one request and one cache entry. */
export function forkSentrySearchKey(search: ForkSentrySearch): string {
	return JSON.stringify({
		projects: search.projects,
		environments: search.environments,
		query: search.query.trim(),
		filters: null,
	} satisfies ForkSentrySearch);
}

/** What the account can see in Sentry, and what the search finds now. */
export function useForkSentryData(
	connectionId: string,
	search: ForkSentrySearch,
	previewDelayMs = 500,
) {
	const { client, hostUrl } = useForkConnections();
	const key = ["fork-integrations", hostUrl];
	const lists = { enabled: !!client, staleTime: 300_000, retry: false };
	const projects = useQuery({
		...lists,
		queryKey: [...key, "sentry-projects", connectionId],
		queryFn: () =>
			required(client).forkTasks.sentryProjects.query({ connectionId }),
	});
	const views = useQuery({
		...lists,
		queryKey: [...key, "sentry-views", connectionId],
		queryFn: () =>
			required(client).forkTasks.sentryViews.query({ connectionId }),
	});
	const wanted = forkSentrySearchKey(search);
	const searched = useDebouncedValue(wanted, previewDelayMs);
	const preview = useQuery({
		queryKey: [...key, "sentry-preview", connectionId, searched],
		queryFn: () =>
			required(client).forkTasks.sentryPreview.query({
				connectionId,
				search: JSON.parse(searched) as ForkSentrySearch,
			}),
		enabled: !!client && !!search.query.trim(),
		placeholderData: keepPreviousData,
		staleTime: 60_000,
		retry: false,
	});
	return {
		projects,
		views: views.data ?? [],
		preview,
		isPreviewStale: wanted !== searched || preview.isPlaceholderData,
	};
}
