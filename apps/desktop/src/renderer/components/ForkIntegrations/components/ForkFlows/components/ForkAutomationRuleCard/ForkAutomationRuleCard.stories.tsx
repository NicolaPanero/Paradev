import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClientProvider } from "@tanstack/react-query";
import { freezeTime } from "renderer/lib/storybook/freezeTime";
import { expect, fn, userEvent, within } from "storybook/test";
import { freeBot } from "../../../ForkBots/fixtures";
import {
	botRule,
	flowRule,
	forkAutomationStoryClient,
	rule,
	scheduleRule,
} from "../../fixtures";
import { ForkAutomationRuleCard } from "./ForkAutomationRuleCard";

const meta = {
	component: ForkAutomationRuleCard,
	decorators: [
		(Story) => (
			<QueryClientProvider
				client={forkAutomationStoryClient({ bots: [freeBot] })}
			>
				<div className="max-w-3xl">
					<Story />
				</div>
			</QueryClientProvider>
		),
	],
	args: { rule, onEdit: fn(), onRuns: fn(), onStarted: fn() },
} satisfies Meta<typeof ForkAutomationRuleCard>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Queued: Story = {
	play: async ({ canvasElement, args }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Runs" }),
		);
		await expect(args.onRuns).toHaveBeenCalledOnce();
	},
};
export const Flow: Story = {
	args: {
		rule: {
			...flowRule,
			flows: { working: 1, waiting: 2, stopped: 0, ready: 1 },
		},
	},
};
export const WakesABot: Story = {
	args: { rule: botRule },
	play: async ({ canvasElement, args }) => {
		const card = within(canvasElement);
		await expect(card.getByText(/Wakes up Ada/)).toBeVisible();
		await userEvent.click(card.getByRole("button", { name: "Open the bot" }));
		await expect(args.onRuns).toHaveBeenCalledOnce();
	},
};
export const Schedule: Story = {
	args: { rule: scheduleRule },
	beforeEach: () => freezeTime(new Date("2026-10-30T10:00:00Z")),
	play: async ({ canvasElement }) => {
		const card = within(canvasElement);
		await expect(card.getByText(/Mon–Fri · 9:00.AM, 2:00.PM/)).toBeVisible();
		await expect(card.getByText(/Sat · every 30 min/)).toBeVisible();
		await expect(card.getByText(/Next run: Fri.*2:00.PM/)).toBeVisible();
		await userEvent.click(card.getByRole("button", { name: "Preview" }));
		await expect(card.getAllByRole("listitem")).toHaveLength(5);
	},
};
export const Paused: Story = {
	args: {
		rule: {
			...rule,
			enabled: false,
			running: 0,
			queued: 0,
			attention: 1,
			options: rule.options && {
				...rule.options,
				pausedReason: "Agent unavailable",
			},
		},
	},
};
export const Inherited: Story = {
	args: {
		rule: { ...rule, jiraStart: "inherit", jql: "assignee = currentUser()" },
	},
};
export const EnableAgain: Story = {
	args: { rule: { ...rule, enabled: false, initialized: true, running: 0 } },
	play: async ({ canvasElement }) => {
		const card = within(canvasElement);
		await userEvent.click(card.getByRole("button", { name: "Enable" }));
		await expect(
			card.getByRole("button", { name: "Skip them and start from now" }),
		).toBeVisible();
		await expect(
			card.getByRole("button", { name: "Run them too" }),
		).toBeVisible();
	},
};
