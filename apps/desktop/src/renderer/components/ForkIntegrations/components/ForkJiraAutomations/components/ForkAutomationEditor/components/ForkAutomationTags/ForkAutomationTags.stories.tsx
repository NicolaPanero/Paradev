import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ForkAutomationTags } from "./ForkAutomationTags";

const meta = {
	component: ForkAutomationTags,
	decorators: [
		(Story) => (
			<div className="max-w-xl p-4">
				<Story />
			</div>
		),
	],
	args: {
		names: new Map([["automation", "triage"]]),
		suggestions: ["automation", "review"],
		value: null,
		sourceKind: "jira",
		onChange: fn(),
	},
} satisfies Meta<typeof ForkAutomationTags>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ExistingRule: Story = {
	play: async ({ canvasElement, args }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Remove jira" }),
		);
		await expect(args.onChange).toHaveBeenCalledWith(["automation"]);
	},
};
export const RenamedGroup: Story = {
	args: { value: [] },
	play: async ({ canvasElement, args }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Add tag…" }),
		);
		const menu = within(document.body);
		await userEvent.type(
			await menu.findByPlaceholderText("Add tag…"),
			"triage",
		);
		await expect(menu.getAllByRole("option")).toHaveLength(1);
		await userEvent.click(
			menu.getByRole("option", { name: "triage (automation)" }),
		);
		await expect(args.onChange).toHaveBeenCalledWith(["automation"]);
	},
};
export const CreateTag: Story = {
	args: { value: ["review"], sourceKind: "schedule" },
	play: async ({ canvasElement, args }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Add tag…" }),
		);
		await userEvent.type(
			await within(document.body).findByPlaceholderText("Add tag…"),
			"Weekday Brief{Enter}",
		);
		await expect(args.onChange).toHaveBeenCalledWith([
			"review",
			"weekday brief",
		]);
	},
};
export const Reset: Story = {
	args: { value: ["automation"] },
	play: async ({ canvasElement, args }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Reset to default" }),
		);
		await expect(args.onChange).toHaveBeenCalledWith(null);
	},
};
