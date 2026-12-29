import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { ForkAutomationStatus } from "./ForkAutomationStatus";

const meta = {
	component: ForkAutomationStatus,
	args: {
		connectionId: "jira",
		issueKey: "APP-12",
		start: {
			projectKey: "APP",
			statusId: "14",
			statusName: "Ready for development",
		},
	},
} satisfies Meta<typeof ForkAutomationStatus>;
export default meta;
type Story = StoryObj<typeof meta>;
export const SpecificStatus: Story = {};
export const Automatic: Story = { args: { start: "inherit", statusId: null } };
export const DifferentProject: Story = {
	args: { issueKey: "WEB-12" },
	play: async ({ canvasElement }) => {
		await expect(
			within(canvasElement).getByText("Keep unchanged"),
		).toBeVisible();
	},
};
