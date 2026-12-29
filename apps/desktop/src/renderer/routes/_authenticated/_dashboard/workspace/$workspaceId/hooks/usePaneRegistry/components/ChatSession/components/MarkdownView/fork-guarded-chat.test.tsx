import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import type { AppRouter } from "@superset/host-service/trpc";
import { workspaceTrpc } from "@superset/workspace-client";
import { QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import { ChatPaneActionsProvider } from "../../providers/ChatPaneActionsProvider";
import { MarkdownView } from "./MarkdownView";

const page = (
	window as unknown as {
		happyDOM: {
			setURL: (url: string) => void;
			settings: { navigation: { disableChildFrameNavigation: boolean } };
		};
	}
).happyDOM;
beforeAll(() => {
	page.setURL("http://localhost/");
	page.settings.navigation.disableChildFrameNavigation = true;
});
afterAll(() => {
	page.setURL("about:blank");
	page.settings.navigation.disableChildFrameNavigation = false;
});
afterEach(cleanup);

const REPLY =
	"```html\n<p>Hi</p>\n```\n\nSee [the docs](https://x.invalid/a?b=c).";

function draw(forkGuarded: boolean) {
	const asked: string[] = [];
	const link: TRPCLink<AppRouter> = () => (call) =>
		observable((observer) => {
			asked.push(call.op.path);
			observer.next({ result: { data: { title: "Docs" } } });
			observer.complete();
		});
	const view = render(
		<workspaceTrpc.Provider
			client={workspaceTrpc.createClient({ links: [link] })}
			queryClient={new QueryClient()}
		>
			<ChatPaneActionsProvider forkGuarded={forkGuarded} workspaceId="w">
				<MarkdownView text={REPLY} final />
			</ChatPaneActionsProvider>
		</workspaceTrpc.Provider>,
	);
	screen.getByRole("link").focus();
	return { asked, hasPage: () => !!view.container.querySelector("iframe") };
}

test("a guarded chat opens pages and links only when the user does", async () => {
	const { asked, hasPage } = draw(true);
	expect(await screen.findByTitle("https://x.invalid/a?b=c")).toBeTruthy();
	expect(asked).toEqual([]);
	expect(hasPage()).toBe(false);
	fireEvent.click(screen.getByRole("button", { name: "Preview" }));
	expect(hasPage()).toBe(true);
});

test("another chat shows the page and the preview of the link by itself", async () => {
	const { asked, hasPage } = draw(false);
	expect(await screen.findByText("Docs")).toBeTruthy();
	expect(asked).toEqual(["linkPreview.get"]);
	expect(hasPage()).toBe(true);
});

test("the chat view hands over what the state of its chat says", async () => {
	const view = `${import.meta.dir}/../SessionView/SessionView.tsx`;
	expect(await Bun.file(view).text()).toContain(
		"forkGuarded={forkIsGuardedChat(session.snapshot.session)}",
	);
});
