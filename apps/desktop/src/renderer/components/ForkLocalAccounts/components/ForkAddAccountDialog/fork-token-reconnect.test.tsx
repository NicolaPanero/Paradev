import { expect, test } from "bun:test";
import { forkHost } from "renderer/test-utils/fork-host";
import { render } from "renderer/test-utils/fork-ui";
import { ForkAddAccountDialog } from "./ForkAddAccountDialog";

test("an account added with a token gets a new token, not a browser sign-in", () => {
	const { wrapper } = forkHost({});
	const shown = (localSetupToken: boolean) => {
		const view = render(
			<ForkAddAccountDialog
				open
				onOpenChange={() => {}}
				hostUrl={null}
				agent="claude"
				switchTarget={{
					agent: "claude",
					credentialKind: "subscription",
					selection: "/home/me/.claude-paradev-work",
					label: "Work",
					localSetupToken,
				}}
				onAccountAdded={() => {}}
				onDefaultSwitched={() => {}}
			/>,
			{ wrapper },
		);
		const text = view.getByRole("dialog").textContent;
		view.unmount();
		return text;
	};
	expect(shown(true)).toContain("claude setup-token");
	expect(shown(false)).toContain("Reconnect account");
});
