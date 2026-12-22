import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { ForkRecoveryStatus } from "./ForkRecoveryStatus";

const meta = {
	component: ForkRecoveryStatus,
	args: { state: undefined, className: "block text-xs text-foreground" },
} satisfies Meta<typeof ForkRecoveryStatus>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Waiting: Story = {
	args: {
		state: { phase: "waiting", nextCheckAt: Date.UTC(2026, 11, 22, 18) },
	},
	play: async ({ canvas }) => {
		await expect(canvas.getByText(/Next check:/)).toBeVisible();
	},
};

export const Switching: Story = {
	args: { state: { phase: "switching", accountLabel: "work@example.com" } },
};

export const NoAccountLeft: Story = {
	args: { state: { phase: "stopped", reason: "no_account" } },
};

export const ResetTooFar: Story = {
	args: { state: { phase: "stopped", reason: "too_late" } },
};
