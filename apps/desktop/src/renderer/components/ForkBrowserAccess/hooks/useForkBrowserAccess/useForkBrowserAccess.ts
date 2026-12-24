import { electronTrpc } from "renderer/lib/electron-trpc";

const POLL_MS = 5000;

export function useForkBrowserAccess() {
	const status = electronTrpc.forkPrivateHost.status.useQuery(undefined, {
		staleTime: 10000,
		refetchInterval: (query) => (query.state.data ? 30000 : false),
	});
	const host = status.data;
	const query = electronTrpc.forkPrivateHost.browserAccess.useQuery(undefined, {
		enabled: !!host?.online && host.browserApproval,
		refetchInterval: POLL_MS,
		retry: false,
	});
	const access = query.data?.supported ? query.data : null;
	const now = Date.now();
	return {
		host,
		supported:
			!!host && host.browserApproval && query.data?.supported !== false,
		isLoading: query.isLoading,
		error: query.error,
		pending: (access?.pending ?? []).filter((item) => item.expiresAt > now),
		browsers: access?.browsers ?? [],
	};
}
