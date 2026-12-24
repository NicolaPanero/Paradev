import { useForkPrivateHost } from "./fork-private-host";

export function forkPrivateHostLabel(url: string) {
	const { hostname } = new URL(url);
	return hostname.split(".")[0] || hostname;
}

export function useForkPrivateHostOf(hostId: string | null | undefined) {
	const host = useForkPrivateHost();
	if (!host || !hostId || hostId !== host.machineId) return null;
	return { name: forkPrivateHostLabel(host.privateUrl), online: host.isOnline };
}
