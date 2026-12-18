import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ForkAutomationWorkflow } from "./ForkAutomationWorkflow";

const meta = {
	component: ForkAutomationWorkflow,
	decorators: [
		(Story) => (
			<div className="max-w-xl">
				<Story />
			</div>
		),
	],
	args: {
		connectionId: "jira",
		project: "",
		start: "inherit",
		onChange: fn(),
		manage: fn(),
	},
} satisfies Meta<typeof ForkAutomationWorkflow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const MultipleProjects: Story = {};
export const Triage: Story = { args: { start: "keep", project: "APP" } };
export const SpecificStatus: Story = {
	args: {
		start: {
			projectKey: "APP",
			statusId: "14",
			statusName: "Ready for development",
		},
	},
	play: async ({ canvasElement, args }) => {
		await userEvent.selectOptions(
			within(canvasElement).getByRole("combobox", {
				name: "Jira status on start",
			}),
			"inherit",
		);
		await expect(args.onChange).toHaveBeenCalledWith("inherit");
	},
};
