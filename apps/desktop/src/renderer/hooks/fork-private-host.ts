import { useMemo } from "react";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { registerForkPrivateHost } from "renderer/lib/fork-private-host-route";

export function useForkPrivateHost() {
	const { data } = electronTrpc.forkPrivateHost.status.useQuery(undefined, {
		staleTime: 10000,
		refetchInterval: (query) => (query.state.data ? 30000 : false),
	});
	return useMemo(() => {
		if (data !== undefined) registerForkPrivateHost(data);
		if (!data) return null;

		return {
			machineId: data.organizationId,
			organizationId: data.organizationId,
			name: new URL(data.url).host,
			version: null,
			platform: "linux" as const,
			installSource: null,
			icon: null,
			color: null,
			allowCloudWorkspaces: false,
			isOnline: data.online,
			isConnecting: false,
			privateUrl: data.url,
		};
	}, [data]);
}
