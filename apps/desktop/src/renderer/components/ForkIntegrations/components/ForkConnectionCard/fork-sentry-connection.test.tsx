import { expect, test } from "bun:test";
import type { ForkConnection } from "@superset/shared/fork-integrations";
import { waitFor, waitForElementToBeRemoved } from "@testing-library/react";
import { forkHost } from "renderer/test-utils/fork-host";
import { fireEvent, render } from "renderer/test-utils/fork-ui";
import { ForkConnectionCard } from "./ForkConnectionCard";

const account: ForkConnection = {
	id: "sentry-1",
	provider: "sentry",
	mode: "token",
	label: "Sentry",
	site: "https://us.sentry.io",
	identity: { id: "1", login: "acme", name: "Acme Travel", avatarUrl: null },
	enabled: true,
	state: "connected",
	source: null,
	error: null,
	verifiedAt: 1,
	expiresAt: null,
	brokerUrl: null,
};

function card(connections: ForkConnection[]) {
	const saved: unknown[] = [];
	const { wrapper } = forkHost({
		queries: { "forkConnections.list": () => ({ version: 12, connections }) },
		mutations: {
			"forkConnections.saveToken": (input) => {
				saved.push(input);
				return account;
			},
		},
	});
	const view = render(
		<ForkConnectionCard
			provider="sentry"
			brokerUrl=""
			onOAuth={() => {}}
			onSetupOAuth={() => {}}
		/>,
		{ wrapper },
	);
	const type = (label: string, value: string) =>
		fireEvent.change(view.getByLabelText(label), { target: { value } });
	return { view, saved, type };
}

test("a Sentry account needs only a token", async () => {
	const { view, saved, type } = card([]);
	fireEvent.click(view.getByRole("button", { name: "Connect" }));
	expect(view.queryByLabelText("Email")).toBeNull();
	expect(view.queryByRole("radio")).toBeNull();
	type("API token", "secret");
	fireEvent.click(view.getByRole("button", { name: "Connect" }));
	await waitForElementToBeRemoved(view.getByLabelText("API token"));
	expect(saved).toEqual([{ provider: "sentry", token: "secret" }]);
});

test("the address and the organization go with the token", async () => {
	const { view, saved, type } = card([]);
	fireEvent.click(view.getByRole("button", { name: "Connect" }));
	type("API token", "secret");
	type("Address (optional)", "https://sentry.example.com");
	type("Organization (optional)", "beta");
	expect(
		view.getByRole("link", { name: "Create a token" }).getAttribute("href"),
	).toBe("https://sentry.example.com/settings/account/api/auth-tokens/");
	fireEvent.click(view.getByRole("button", { name: "Connect" }));
	await waitFor(() => expect(saved).toHaveLength(1));
	expect(saved[0]).toEqual({
		provider: "sentry",
		token: "secret",
		site: "https://sentry.example.com",
		organization: "beta",
	});
});

test("a second account does not take the address of the first one", async () => {
	const { view, saved, type } = card([account]);
	await view.findByText("Acme Travel · https://us.sentry.io · API token");
	fireEvent.pointerDown(view.getByRole("button", { name: "More actions" }), {
		button: 0,
		ctrlKey: false,
	});
	fireEvent.click(await view.findByRole("menuitem", { name: "Add account" }));
	type("API token", "secret");
	fireEvent.click(view.getByRole("button", { name: "Connect" }));
	await waitFor(() => expect(saved).toHaveLength(1));
	expect(saved[0]).toEqual({ provider: "sentry", token: "secret" });
});
