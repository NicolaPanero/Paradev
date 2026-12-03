import { afterEach, expect, test } from "bun:test";
import { resolveHostUrl } from "renderer/hooks/host-service/useHostTargetUrl/resolveHostUrl";
import {
	forkPrivateHostUrl,
	registerForkPrivateHost,
} from "./fork-private-host-route";
import {
	getHostServiceHeaders,
	getHostServiceWsToken,
	usesRelayJwt,
} from "./host-service-auth";

const host = {
	organizationId: "7d5a4b9e-6f0b-4c43-a1c2-4d0f2b8e9a10",
	url: "https://dev.example.ts.net:8443",
	token: "a".repeat(43),
};

afterEach(() => registerForkPrivateHost(null));

test("a paired private host routes by its id and sends only its device token", () => {
	expect(usesRelayJwt(host.url)).toBe(false);
	expect(getHostServiceWsToken(host.url)).toBeNull();
	registerForkPrivateHost(host);
	expect(forkPrivateHostUrl(host.organizationId)).toBe(host.url);
	expect(
		resolveHostUrl({
			hostId: host.organizationId,
			machineId: "this-mac",
			activeHostUrl: "http://127.0.0.1:1",
			organizationId: "user-org",
			relayUrl: "https://relay.invalid",
		}),
	).toBe(host.url);
	expect(getHostServiceHeaders(host.url).Authorization).toBe(
		`Bearer ${host.token}`,
	);
	registerForkPrivateHost(null);
	expect(forkPrivateHostUrl(host.organizationId)).toBeNull();
	expect(getHostServiceWsToken(host.url)).toBeNull();
});
