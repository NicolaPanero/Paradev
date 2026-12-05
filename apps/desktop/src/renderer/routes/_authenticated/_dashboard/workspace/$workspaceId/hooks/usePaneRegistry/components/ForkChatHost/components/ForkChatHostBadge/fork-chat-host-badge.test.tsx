import { expect, test } from "bun:test";
import { render } from "renderer/test-utils/fork-ui";
import { ForkChatHostBadge } from "./ForkChatHostBadge";

test("a chat on the private host names the host in its header", () => {
	const view = render(<ForkChatHostBadge name="alwaysfree" online />);
	expect(view.getByText("On alwaysfree")).toBeTruthy();
});
