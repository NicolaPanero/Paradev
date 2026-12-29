import { expect, test } from "bun:test";
import { forkChatWebLinkAction } from "./fork-chat-web-link-action";

test("chat web links use the integrated browser on a regular click and the default browser on Command-click", () => {
	const url = "https://example.com";
	const plain = { metaKey: false, ctrlKey: false, shiftKey: false };
	const command = { ...plain, metaKey: true };
	expect(forkChatWebLinkAction(plain, url, () => null)).toBe("pane");
	expect(forkChatWebLinkAction(command, url, () => "pane")).toBe("external");
	expect(forkChatWebLinkAction(command, url, () => "pane", "newTab")).toBe(
		"newTab",
	);
});
