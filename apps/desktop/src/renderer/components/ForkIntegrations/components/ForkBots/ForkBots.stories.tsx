import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ContextType } from "react";
import { freezeTime } from "renderer/lib/storybook/freezeTime";
import { StoryRouter } from "renderer/lib/storybook/StoryRouter";
import { LocalHostServiceContext } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider/LocalHostServiceProvider";
import { expect, userEvent, within } from "storybook/test";
import { ForkBots } from "./ForkBots";
import {
	askingBot,
	FORK_BOTS_NOW,
	forkBotStoryClient,
	freeBot,
	pausedBot,
} from "./fixtures";

const localHost: ContextType<typeof LocalHostServiceContext> = {
	machineId: "machine",
	activeHostUrl: null,
	activeOrganizationId: "org",
	activeOrganizationName: "Acme",
	hostServiceStatus: "running",
	waitForHostReady: async () => null,
};
const shows =
	(text: RegExp) =>
	async ({ canvasElement }: { canvasElement: HTMLElement }) => {
		await expect(
			(await within(canvasElement).findAllByText(text))[0],
		).toBeVisible();
	};

const meta = {
	component: ForkBots,
	beforeEach: () => freezeTime(new Date(FORK_BOTS_NOW)),
	parameters: { client: () => forkBotStoryClient() },
	decorators: [
		(Story, { parameters }) => (
			<StoryRouter>
				<QueryClientProvider client={parameters.client()}>
					<LocalHostServiceContext.Provider value={localHost}>
						<div className="flex h-screen">
							<Story />
						</div>
					</LocalHostServiceContext.Provider>
				</QueryClientProvider>
			</StoryRouter>
		),
	],
	args: { search: {} },
} satisfies Meta<typeof ForkBots>;
export default meta;
type Story = StoryObj<typeof meta>;

export const All: Story = { play: shows(/Questions for you/) };
export const FirstBot: Story = {
	parameters: { client: () => forkBotStoryClient([]) },
	play: shows(/Create your first bot/),
};
export const Free: Story = {
	args: { search: { bot: freeBot.id } },
	play: shows(/What wakes it up/),
};
export const Asks: Story = {
	args: { search: { bot: askingBot.id } },
	play: async ({ canvasElement }) => {
		const page = within(canvasElement);
		await expect(
			await page.findByRole("button", { name: "Yes, in this one" }),
		).toBeEnabled();
		await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
	},
};
export const PausedItself: Story = {
	args: { search: { bot: pausedBot.id } },
	play: async ({ canvasElement }) => {
		const page = within(canvasElement);
		await userEvent.click(await page.findByRole("button", { name: "Resume" }));
		await expect(
			page.getByRole("button", { name: "Skip them and start from now" }),
		).toBeVisible();
	},
};
export const NoRequestsLeft: Story = {
	args: { search: { bot: freeBot.id } },
	parameters: {
		client: () =>
			forkBotStoryClient([
				{
					...freeBot,
					state: "request_limit",
					requestsToday: 200,
					maxRequests: 200,
					limitResetsAt: FORK_BOTS_NOW + 3_600_000,
				},
			]),
	},
	play: async ({ canvasElement }) => {
		const page = within(canvasElement);
		await expect(
			(await page.findAllByText(/used its model requests for today/))[0],
		).toBeVisible();
		await expect(page.getByText(/raise the number of model/)).toBeVisible();
		await expect(page.queryByText(/another account/)).toBeNull();
	},
};
export const Stopped: Story = {
	args: { search: { bot: freeBot.id } },
	parameters: {
		client: () =>
			forkBotStoryClient([
				{
					...freeBot,
					state: "paused",
					paused: true,
					stopped: true,
					freshChat: true,
					terminalId: null,
				},
			]),
	},
	play: async ({ canvasElement }) => {
		const page = within(canvasElement);
		await expect(
			await page.findByText(/knows only what is in its memory/),
		).toBeVisible();
		await expect(page.getByText(/without a note/)).toBeVisible();
		await expect(page.queryByText(/still write to it/)).toBeNull();
	},
};
export const NewBot: Story = {
	args: { search: { edit: "new" } },
	play: async ({ canvasElement }) => {
		const page = within(canvasElement);
		const create = await page.findByRole("button", { name: "Create the bot" });
		await expect(create).toBeDisabled();
		await userEvent.type(page.getByLabelText("Name"), "Ada");
		await userEvent.click(
			page.getByRole("button", { name: "Look after the errors" }),
		);
		await userEvent.click(page.getByLabelText("Customer portal"));
		await expect(create).toBeEnabled();
		await expect(page.getByRole("radio", { name: "Developer" })).toBeChecked();
		await userEvent.click(page.getByRole("radio", { name: "Full access" }));
		await expect(page.getByLabelText(/I allow unrestricted/)).toBeRequired();
	},
};
export const Approval: Story = {
	args: { search: { bot: freeBot.id } },
	parameters: {
		client: () =>
			forkBotStoryClient([
				{
					...freeBot,
					approvals: [
						{
							id: "pending",
							projectId: "Customer portal",
							title: "Fix the date",
							prompt: "Show the booking date in local time.",
							createdAt: FORK_BOTS_NOW,
						},
					],
				},
			]),
	},
	play: shows(/Approve workspace/),
};
export const EditABot: Story = {
	args: { search: { bot: freeBot.id, edit: freeBot.id } },
	play: shows(/What does it do/),
};
