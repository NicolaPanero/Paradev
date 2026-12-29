import { expect, test } from "bun:test";
import { forkHost } from "renderer/test-utils/fork-host";
import { render } from "renderer/test-utils/fork-ui";
import { ForkOnboardingConnections } from "./components/ForkOnboardingConnections/ForkOnboardingConnections";
import { ForkIntegrations } from "./ForkIntegrations";

const host = (version: number) =>
	forkHost({
		queries: {
			"forkConnections.list": () => ({
				version,
				connections: [],
				brokerUrl: "",
			}),
			"forkConnections.availability": () => [],
			"system.detectGhCli": () => ({ installed: false }),
			"system.detectBrew": () => ({ installed: false }),
		},
	});

test.each([
	[12, true],
	[11, false],
])("a host with version %d offers Sentry: %p", async (version, offered) => {
	const view = render(<ForkIntegrations />, {
		wrapper: host(version).wrapper,
	});
	expect(await view.findByRole("region", { name: "Jira" })).toBeDefined();
	expect(view.queryByRole("region", { name: "Sentry" }) !== null).toBe(offered);
});

test("the first start does not ask for Sentry", async () => {
	const view = render(<ForkOnboardingConnections fallback={null} />, {
		wrapper: host(12).wrapper,
	});
	expect(await view.findByRole("region", { name: "Jira" })).toBeDefined();
	expect(view.queryByRole("region", { name: "Sentry" })).toBeNull();
});
