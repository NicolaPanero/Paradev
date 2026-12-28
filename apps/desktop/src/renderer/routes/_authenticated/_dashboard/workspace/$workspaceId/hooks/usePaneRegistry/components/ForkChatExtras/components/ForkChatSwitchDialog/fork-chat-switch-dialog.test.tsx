import { afterEach, expect, mock, test } from "bun:test";
import type { RendererContext } from "@superset/panes";
import { WorkspaceClientProvider } from "@superset/workspace-client";
import { initTRPC } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import type { ContextType, ReactNode } from "react";
import {
	removeHostServiceSecret,
	setHostServiceSecret,
} from "renderer/lib/host-service-auth";
import { HostWorkspacesContext } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { LocalHostServiceContext } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider";
import {
	act,
	cleanup,
	fireEvent,
	flush,
	render,
	waitFor,
} from "renderer/test-utils/fork-ui";
import superjson from "superjson";
import { z } from "zod";
import type { PaneViewerData, TerminalPaneData } from "../../../../../../types";
import { ForkChatSwitchDialog } from "./ForkChatSwitchDialog";

const WORKSPACE = "00000000-0000-4000-8000-000000000001";
const TERMINAL = "00000000-0000-4000-8000-000000000002";
const later = [{ type: "text", text: "Then run the tests" }];

const stops: (() => void)[] = [];
afterEach(() => {
	cleanup();
	for (const stop of stops.splice(0)) stop();
});

/** A computer with a Claude chat at rest and a Codex account to move it to. */
function computer({
	queued = [] as unknown[],
	backgroundTasks = [] as unknown[],
	slow = "",
} = {}) {
	const calls: string[] = [];
	const slowCall = Promise.withResolvers<void>();
	const called = async (name: string) => {
		calls.push(name);
		if (name === slow) await slowCall.promise;
	};
	const host = initTRPC.create({ transformer: superjson });
	const chat = initTRPC.create();
	const answer = (value: unknown) =>
		host.procedure.input(z.any()).query(() => value);
	const does = (name: string, value: unknown) =>
		host.procedure.input(z.any()).mutation(async () => {
			await called(name);
			return value;
		});
	const hostRouter = host.router({
		settings: host.router({
			agentConfigs: host.router({
				list: answer(
					["claude", "codex"].map((id) => ({
						id,
						presetId: id,
						label: id === "claude" ? "Claude" : "Codex",
						resumeArgs: ["resume"],
					})),
				),
			}),
		}),
		sessionTransfer: host.router({
			capabilities: answer({
				nativeAvailable: true,
				adapters: ["claude", "codex"].map((agent) => ({
					agent,
					verified: true,
				})),
			}),
			prepareFromChat: does("convert", {
				targetSessionId: "codex-session",
				warnings: [],
			}),
			cancel: does("cancel", { cancelled: true }),
		}),
		agents: host.router({
			prepareAcpLaunch: does("prepare", {
				agentConfigId: "codex",
				accountSelection: "work",
			}),
			accountOptions: answer([
				{ selection: "work", label: "Work", managed: true },
			]),
			quotaRecovery: answer({ manualAccountSwitch: false }),
		}),
		terminalAgents: host.router({
			listByWorkspace: answer([
				{
					terminalId: TERMINAL,
					workspaceId: WORKSPACE,
					chatSessionId: "chat-1",
					backgroundTasks,
					queuedPrompts: queued.length,
				},
			]),
		}),
		usage: host.router({
			quota: answer([]),
			launchAccount: host.procedure
				.input(z.object({ validate: z.boolean().optional() }))
				.query(async ({ input }) => {
					if (input.validate) await called("check account");
					return {
						isolationVersion: 1,
						environmentOverride: false,
						defaultSelection: "work",
					};
				}),
		}),
	});
	const chatRouter = chat.router({
		getSession: chat.procedure.input(z.any()).query(() => ({
			live: true,
			session: { id: "chat-1", status: "idle" },
			cursor: null,
		})),
		getQueue: chat.procedure.input(z.any()).query(() => ({
			live: true,
			paused: queued.length > 0,
			limited: false,
			prompts: queued.map((content) => ({ content, fullContent: content })),
		})),
		closeSession: chat.procedure.input(z.any()).mutation(() => called("close")),
	});
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: (req) => {
			const isChat = new URL(req.url).pathname.startsWith("/chat-v3/");
			return fetchRequestHandler({
				req,
				endpoint: isChat ? "/chat-v3/trpc" : "/trpc",
				router: isChat ? chatRouter : hostRouter,
				allowMethodOverride: true,
			});
		},
	});
	const url = server.url.origin;
	setHostServiceSecret(url, "host-secret");
	stops.push(() => {
		removeHostServiceSecret(url);
		void server.stop(true);
	});
	const workspace = {
		id: WORKSPACE,
		hostId: "machine",
		organizationId: "org",
	};
	const wrapper = ({ children }: { children: ReactNode }) => (
		<LocalHostServiceContext.Provider
			value={
				{ machineId: "machine", activeHostUrl: url } as NonNullable<
					ContextType<typeof LocalHostServiceContext>
				>
			}
		>
			<HostWorkspacesContext.Provider
				value={
					{
						workspaces: [workspace],
						findWorkspace: () => workspace,
						isReady: true,
					} as unknown as NonNullable<ContextType<typeof HostWorkspacesContext>>
				}
			>
				<WorkspaceClientProvider cacheKey={url} hostUrl={url}>
					{children}
				</WorkspaceClientProvider>
			</HostWorkspacesContext.Provider>
		</LocalHostServiceContext.Provider>
	);
	return { calls, wrapper, finishSlowCall: slowCall.resolve };
}

function switchToCodex(host: ReturnType<typeof computer>) {
	const data = {
		terminalId: TERMINAL,
		agentSurface: "acp",
		acpSessionId: "chat-1",
		acpAgentConfigId: "claude",
		agent: { id: "claude", sessionId: "claude-session" },
	} as TerminalPaneData;
	const updateData = mock((_data: PaneViewerData) => {
		host.calls.push("move");
	});
	const onClose = mock();
	const ctx = {
		pane: { id: "pane", kind: "terminal", data },
		actions: { updateData, setTitle: mock() },
	} as unknown as RendererContext<PaneViewerData>;
	const dialog = (request: { configId: string; direct: boolean } | null) => (
		<ForkChatSwitchDialog
			ctx={ctx}
			workspaceId={WORKSPACE}
			data={data}
			request={request}
			onOpenAgentChat={mock(async () => null)}
			onClose={onClose}
		/>
	);
	const view = render(dialog({ configId: "codex", direct: true }), {
		wrapper: host.wrapper,
	});
	return { view, updateData, onClose, hide: () => view.rerender(dialog(null)) };
}

test("Switch waits for confirmation before sharing an idle chat with another provider", async () => {
	const host = computer();
	const { view, updateData, onClose } = switchToCodex(host);
	await view.findByText(/new provider may receive private data/);
	expect(host.calls).toEqual([]);
	fireEvent.click(view.getByRole("button", { name: "Switch" }));
	await waitFor(() => expect(host.calls).toContain("close"));
	expect(host.calls).toEqual([
		"check account",
		"prepare",
		"convert",
		"move",
		"close",
	]);
	expect(updateData.mock.calls[0]?.[0]).toMatchObject({
		agent: { id: "codex", sessionId: "codex-session" },
		acpAccountSelection: "work",
	});
	expect(onClose).toHaveBeenCalled();
});

test("queued messages ask first, and then go to the new agent", async () => {
	const host = computer({ queued: [later] });
	const { view, updateData } = switchToCodex(host);
	await view.findByText(/queued messages go to the new agent/);
	expect(host.calls).toEqual([]);
	fireEvent.click(view.getByRole("button", { name: "Switch" }));
	await waitFor(() => expect(host.calls).toContain("close"));
	expect(updateData.mock.calls[0]?.[0]).toMatchObject({
		queuedPrompts: [later],
	});
});

test("work in the background asks first, because the switch stops it", async () => {
	const host = computer({
		backgroundTasks: [
			{ id: "1", kind: "process", name: "bun test", canStop: true },
		],
	});
	const { view } = switchToCodex(host);
	await view.findByText(/still works in the background/);
	expect(host.calls).toEqual([]);
});

for (const [slow, before] of [
	["check account", []],
	["convert", ["check account", "prepare"]],
] as const)
	test(`Cancel during "${slow}" leaves the chat as it is`, async () => {
		const host = computer({ slow });
		const { view, updateData, onClose, hide } = switchToCodex(host);
		fireEvent.click(await view.findByRole("button", { name: "Switch" }));
		await waitFor(() => expect(host.calls).toEqual([...before, slow]));
		fireEvent.click(view.getByRole("button", { name: "Cancel" }));
		expect(onClose).toHaveBeenCalled();
		hide();
		host.finishSlowCall();
		await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
		await flush();
		expect(host.calls.filter((call) => call !== "cancel")).toEqual([
			...before,
			slow,
		]);
		expect(updateData).not.toHaveBeenCalled();
	});
