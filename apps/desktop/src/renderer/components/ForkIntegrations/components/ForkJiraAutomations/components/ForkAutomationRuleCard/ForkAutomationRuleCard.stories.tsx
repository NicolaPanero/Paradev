import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClientProvider } from "@tanstack/react-query";
import { expect, fn, userEvent, within } from "storybook/test";
import { forkAutomationStoryClient, rule } from "../../fixtures";
import { ForkAutomationRuleCard } from "./ForkAutomationRuleCard";

const meta = {
	component: ForkAutomationRuleCard,
	decorators: [
		(Story) => (
			<QueryClientProvider client={forkAutomationStoryClient()}>
				<div className="max-w-3xl">
					<Story />
				</div>
			</QueryClientProvider>
		),
	],
	args: { rule, onEdit: fn(), onRuns: fn() },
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
export const Paused: Story = {
	args: {
		rule: {
			...rule,
			enabled: false,
			running: 0,
			queued: 0,
			attention: 1,
			options: { sourceKind: "jira", pausedReason: "Agent unavailable" },
		},
	},
};
export const Inherited: Story = {
	args: {
		rule: { ...rule, jiraStart: "inherit", jql: "assignee = currentUser()" },
	},
};
