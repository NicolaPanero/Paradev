import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { ForkClaudeBotAccess } from "./ForkClaudeBotAccess";

const account = {
	available: true,
	forcedApi: false,
	selection: "/home/me/.claude-work",
	options: {
		data: [{ selection: "/home/me/.claude-work", label: "~/.claude-work" }],
	},
	quota: {
		data: [
			{
				agent: "claude",
				selection: "/home/me/.claude-work",
				email: "marta@example.com",
			},
		],
	},
} as unknown as ComponentProps<typeof ForkClaudeBotAccess>["account"];

const clientWith = (state: string) => {
	const client = new QueryClient();
	client.setQueryData(
		["fork-integrations", null, "bots", "claude-access", account.selection],
		{ state },
	);
	return client;
};

const meta = {
	component: ForkClaudeBotAccess,
	args: { account, Terminal: fn(() => <pre>$ claude setup-token</pre>) },
	parameters: { state: "needed" },
	decorators: [
		(Story, { parameters }) => (
			<QueryClientProvider client={clientWith(parameters.state)}>
				<div className="grid max-w-2xl grid-cols-2 p-6">
					<Story />
				</div>
			</QueryClientProvider>
		),
	],
} satisfies Meta<typeof ForkClaudeBotAccess>;
export default meta;
type Story = StoryObj<typeof meta>;

const shows =
	(text: RegExp) =>
	async ({ canvasElement }: { canvasElement: HTMLElement }) => {
		await expect(within(canvasElement).getByText(text)).toBeVisible();
	};

export const NotAuthorized: Story = { play: shows(/only once/) };
export const SignIn: Story = {
	play: async ({ canvasElement }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Authorize" }),
		);
		const text = await within(document.body).findByText(/marta@example.com/);
		await waitFor(() => expect(text).toBeVisible());
	},
};
export const Authorized: Story = {
	parameters: { state: "allowed" },
	play: shows(/can use this Claude account/),
};
export const ApiBilling: Story = {
	parameters: { state: "api_key" },
	play: shows(/API billing/),
};
