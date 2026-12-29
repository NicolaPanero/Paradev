import { expect, mock, test } from "bun:test";
import type { ComponentProps } from "react";
import { forkHost } from "renderer/test-utils/fork-host";
import { fireEvent, flush, render, waitFor } from "renderer/test-utils/fork-ui";
import { ForkClaudeBotAccess } from "./ForkClaudeBotAccess";

type Props = ComponentProps<typeof ForkClaudeBotAccess>;
type Terminal = NonNullable<Props["Terminal"]>;

const TOKEN = `sk-ant-oat01-${"t".repeat(60)}`;

const accountOf = (change: object = {}) =>
	({
		available: true,
		forcedApi: false,
		selection: "/work",
		options: { data: [{ selection: "/work", label: "~/.claude-work" }] },
		quota: {
			data: [{ agent: "claude", selection: "/work", email: "ada@example.com" }],
		},
		...change,
	}) as unknown as Props["account"];

test("one authorization is enough for a Claude account, until the user removes it", async () => {
	let state = "needed";
	const saved: unknown[] = [];
	const { wrapper } = forkHost({
		queries: {
			"forkConnections.list": () => ({ connections: [] }),
			"forkTasks.botClaudeAccess": () => ({ state }),
		},
		mutations: {
			"forkTasks.botAllowClaude": (input) => {
				saved.push(input);
				state = "allowed";
			},
			"forkTasks.botForgetClaude": () => {
				state = "needed";
			},
		},
	});
	let printed = "Sign-in failed";
	const Terminal: Terminal = ({ command, onExit }) => (
		<button type="button" onClick={() => onExit(0, printed)}>
			{command}
		</button>
	);
	const submit = mock((event: { preventDefault(): void }) =>
		event.preventDefault(),
	);
	const view = render(
		<form onSubmit={submit}>
			<ForkClaudeBotAccess account={accountOf()} Terminal={Terminal} />
		</form>,
		{ wrapper },
	);
	fireEvent.click(await view.findByRole("button", { name: "Authorize" }));
	expect(view.getByRole("dialog").textContent).toContain("ada@example.com");
	const terminal = { name: "claude setup-token", hidden: true };
	fireEvent.click(view.getByRole("button", terminal));
	expect(view.getByRole("alert").textContent).toContain("No token found");
	printed = `Your token:\n${TOKEN}\n`;
	fireEvent.click(view.getByRole("button", { name: "Try again" }));
	fireEvent.click(view.getByRole("button", terminal));
	await view.findByText("Protected bots can use this Claude account.");
	await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
	expect(saved).toEqual([{ account: "/work", token: TOKEN }]);
	fireEvent.click(view.getByRole("button", { name: "Remove authorization" }));
	await view.findByRole("button", { name: "Authorize" });
	expect(submit).not.toHaveBeenCalled();
});

test("an account that needs no authorization, or cannot have one, does not ask for it", async () => {
	const shown = async (state: string, change?: object) => {
		const asked = mock(() => ({ state }));
		const { wrapper } = forkHost({
			queries: {
				"forkConnections.list": () => ({ connections: [] }),
				"forkTasks.botClaudeAccess": asked,
			},
		});
		const view = render(<ForkClaudeBotAccess account={accountOf(change)} />, {
			wrapper,
		});
		if (!change) await waitFor(() => expect(asked).toHaveBeenCalled());
		await new Promise((resolve) => setTimeout(resolve, 0));
		await flush();
		const text = view.container.textContent;
		const button = view.queryByRole("button");
		view.unmount();
		expect(button).toBeNull();
		return text;
	};
	expect(await shown("token")).toBe("");
	expect(await shown("needed", { forcedApi: true })).toBe("");
	expect(await shown("needed", { selection: undefined })).toBe("");
	expect(await shown("api_key")).toContain("API billing");
	expect(await shown("signed_out")).toContain("signed out");
});
