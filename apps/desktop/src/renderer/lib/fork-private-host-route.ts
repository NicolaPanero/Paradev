import {
	removeHostServiceSecret,
	setHostServiceSecret,
} from "./host-service-auth";

let current: { organizationId: string; url: string } | null = null;
export function registerForkPrivateHost(
	host: { organizationId: string; url: string; token: string } | null,
) {
	if (current && current.url !== host?.url)
		removeHostServiceSecret(current.url);
	current = host;
	if (host) setHostServiceSecret(host.url, host.token);
}
export function forkPrivateHostUrl(hostId: string | null) {
	return current && hostId === current.organizationId ? current.url : null;
}
export function hasForkPrivateHost() {
	return current !== null;
}
