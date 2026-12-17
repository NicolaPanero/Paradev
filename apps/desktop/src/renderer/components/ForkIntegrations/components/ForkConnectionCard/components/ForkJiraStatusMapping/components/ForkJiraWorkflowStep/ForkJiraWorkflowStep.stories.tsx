import type { Meta, StoryObj } from "@storybook/react-vite";
import { FORK_JIRA_KEEP } from "@superset/shared/fork-integrations";
import { Zap } from "lucide-react";
import { expect, fn, userEvent, within } from "storybook/test";
import { ForkJiraWorkflowStep } from "./ForkJiraWorkflowStep";

const meta = {
	component: ForkJiraWorkflowStep,
	decorators: [
		(Story) => (
			<div className="@container/jira-settings max-w-3xl p-4">
				<Story />
			</div>
		),
	],
	args: {
		id: "jira-start",
		icon: Zap,
		title: "Automation started",
		value: "",
		disabled: false,
		loading: false,
		allowKeep: true,
		onChange: fn(),
		statuses: [
			{ id: "14", name: "In progress", category: "indeterminate" },
			{ id: "21", name: "Review", category: "indeterminate" },
		],
		automaticHelp: "Automatic selects an available in-progress status.",
	},
} satisfies Meta<typeof ForkJiraWorkflowStep>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Automatic: Story = {};
export const KeepUnchanged: Story = { args: { value: FORK_JIRA_KEEP } };
export const Custom: Story = {
	args: { value: "14" },
	play: async ({ canvasElement, args }) => {
		await userEvent.click(within(canvasElement).getByRole("combobox"));
		await userEvent.click(
			await within(document.body).findByRole("option", {
				name: "Keep unchanged",
			}),
		);
		await expect(args.onChange).toHaveBeenCalledWith(FORK_JIRA_KEEP);
	},
};
export const Loading: Story = { args: { disabled: true, loading: true } };
