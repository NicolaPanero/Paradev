import { expect, mock, test } from "bun:test";
import { fireEvent, flush, render } from "renderer/test-utils/fork-ui";
import { ForkAccountSwitchProvider } from "../../providers/ForkAccountSwitchProvider";
import { UsageAccountMenu } from ".";

test("a chat at its limit moves to the picked login and continues, without changing the default", async () => {
	const onSwitch = mock(async () => true);
	const setDefault = mock(async () => {});
	const account = (selection: string, name: string, usedPercent: number) => ({
		selection,
		name,
		email: null,
		plan: "max",
		isSystemDefault: false,
		usage: { label: "Weekly", usedPercent },
	});
	const view = render(
		<ForkAccountSwitchProvider
			value={{
				agentLabel: "Codex",
				current: "/work",
				accounts: [
					account("/work", "Work", 100),
					account("/home", "Personal", 12),
				],
				switching: false,
				onSwitch,
			}}
		>
			<UsageAccountMenu agent="codex" onSwitch={setDefault} />
		</ForkAccountSwitchProvider>,
	);
	fireEvent.keyDown(view.getByRole("button", { name: "Switch account" }), {
		key: "Enter",
	});
	await flush();
	expect(view.queryByText("CLI login")).toBeNull();
	fireEvent.click(await view.findByText("Personal"));
	await flush();
	expect(onSwitch.mock.calls).toEqual([
		["/home", { continueTask: true }],
	] as never);
	expect(setDefault).not.toHaveBeenCalled();
});
