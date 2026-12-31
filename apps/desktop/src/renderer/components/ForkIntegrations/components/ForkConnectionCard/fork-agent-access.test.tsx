import { expect, test } from "bun:test";
import type { ForkConnection } from "@superset/shared/fork-integrations";
import { waitFor } from "@testing-library/react";
import { TRPCError } from "@trpc/server";
import { forkHost } from "renderer/test-utils/fork-host";
import { fireEvent, render } from "renderer/test-utils/fork-ui";
import { ForkConnectionCard } from "./ForkConnectionCard";

function card(version = 16, change: Partial<ForkConnection> = {}) {
	const account: ForkConnection = {
		id: "jira-1",
		provider: "jira",
		mode: "token",
		label: "Jira",
		site: "https://acme.atlassian.net",
		identity: { id: "1", login: "sam", name: "Sam", avatarUrl: null },
		enabled: true,
		state: "connected",
		source: null,
		error: null,
		verifiedAt: 1,
		expiresAt: null,
		brokerUrl: null,
		...change,
	};
	const sent: unknown[] = [];
	let refuse = false;
	const { wrapper } = forkHost({
		queries: {
			"forkConnections.list": () => ({ version, connections: [account] }),
		},
		mutations: {
			"forkConnections.setAgentAccess": (input) => {
				sent.push(input);
				if (refuse)
					throw new TRPCError({ code: "NOT_FOUND", message: "No account" });
				account.agentAccess = (input as { enabled: boolean }).enabled;
				return { ok: true };
			},
		},
	});
	const view = render(
		<ForkConnectionCard
			provider={account.provider}
			brokerUrl=""
			onOAuth={() => {}}
			onSetupOAuth={() => {}}
		/>,
		{ wrapper },
	);
	const settled = async (control: HTMLElement) => {
		await waitFor(() => expect(sent).toHaveLength(1));
		await waitFor(() => expect(control.hasAttribute("disabled")).toBe(false));
		return control.getAttribute("aria-checked");
	};
	return {
		view,
		sent,
		settled,
		refuse: () => {
			refuse = true;
		},
	};
}

test("agents get the Jira account only after the user turns it on", async () => {
	const { view, sent, settled } = card();
	const control = await view.findByRole("switch", {
		name: "Let agents use Jira",
	});
	expect(control.getAttribute("aria-checked")).toBe("false");
	fireEvent.click(control);
	expect(await settled(control)).toBe("true");
	expect(sent).toEqual([{ id: "jira-1", enabled: true }]);
});

test("a change that the host refuses goes back to the saved value", async () => {
	const { view, refuse, settled } = card();
	refuse();
	const control = await view.findByRole("switch");
	fireEvent.click(control);
	expect(await settled(control)).toBe("false");
});

test("each service has the switch when the host can save it", async () => {
	const { view } = card(16, { provider: "bitbucket", site: null });
	await view.findByRole("switch", { name: "Let agents use Bitbucket" });
});

test.each([
	["an older host", 14, {}],
	["an older host for another service", 15, { provider: "sentry" as const }],
	["the login of gh", 16, { provider: "github", mode: "system" } as const],
])("%s shows no switch", async (_name, version, change) => {
	const { view } = card(version, change);
	await view.findByText("Connected");
	expect(view.queryByRole("switch")).toBeNull();
});
