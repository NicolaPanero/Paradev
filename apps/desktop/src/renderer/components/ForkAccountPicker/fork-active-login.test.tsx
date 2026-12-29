import { expect, test } from "bun:test";
import {
	createMemoryHistory,
	createRootRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { act, flush, queryFixture, render } from "renderer/test-utils/fork-ui";
import { ForkAccountPicker } from "./ForkAccountPicker";
import type { useForkCreationAccount } from "./useForkCreationAccount";

test("a running CLI chat shows its login even with no selectable profiles", async () => {
	const query = queryFixture();
	const email = "active@example.invalid";
	const account = {
		activeEmail: email,
		enabled: true,
		available: true,
		selection: null,
		pickerOpen: true,
		setPickerOpen: () => {},
		options: { isSuccess: true, data: [] },
		quota: { data: [] },
	} as unknown as ReturnType<typeof useForkCreationAccount>;
	const router = createRouter({
		routeTree: createRootRoute({
			component: () => (
				<ForkAccountPicker account={account} provider="claude" compact />
			),
		}),
		history: createMemoryHistory(),
	});
	await act(async () => {
		await router.load();
	});
	const view = render(<RouterProvider router={router} />, {
		wrapper: query.wrapper,
	});
	await flush();
	expect(view.getByRole("button", { name: email })).toBeDefined();
	expect(view.getByText(email)).toBeDefined();
	expect(
		view.queryByText("Add an account to start chatting.")?.textContent,
	).toBeUndefined();
	expect(view.getByRole("menuitem", { name: "Add account" })).toBeDefined();
});
