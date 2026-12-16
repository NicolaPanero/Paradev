import type { Meta, StoryObj } from "@storybook/react-vite";
import { StoryElectronTrpcProvider } from "renderer/lib/storybook/StoryElectronTrpcProvider";
import { expect, fn, waitFor, within } from "storybook/test";
import { ForkRemoteCodexLogin } from "./ForkRemoteCodexLogin";

const hostUrl = "https://ubuntu.example.ts.net";
const selection = "/home/dev/.codex-work";
const start = fn();

const meta = {
	component: ForkRemoteCodexLogin,
	args: {
		hostUrl,
		target: {
			agent: "codex",
			credentialKind: "subscription",
			selection,
			label: "Work",
		},
		ready: true,
		children: <code>CODEX_HOME={selection} codex login</code>,
	},
	decorators: [
		(Story, context) => (
			<StoryElectronTrpcProvider
				answers={{
					"forkPrivateHost.status": () => ({ url: hostUrl }),
					"forkPrivateHost.reconnectCodex": context.parameters.fail
						? () => {
								throw Error("SSH unavailable");
							}
						: start,
				}}
			>
				<Story />
			</StoryElectronTrpcProvider>
		),
	],
} satisfies Meta<typeof ForkRemoteCodexLogin>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Browser: Story = {
	play: async () => {
		await waitFor(() =>
			expect(start).toHaveBeenCalledWith(
				expect.objectContaining({ hostUrl, selection }),
			),
		);
	},
};

export const Manual: Story = {
	args: { hostUrl: "https://other.example.ts.net" },
};

export const Retry: Story = {
	parameters: { fail: true },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		await canvas.findByRole("alert");
		expect(canvas.getByText(/CODEX_HOME/)).toBeVisible();
	},
};
