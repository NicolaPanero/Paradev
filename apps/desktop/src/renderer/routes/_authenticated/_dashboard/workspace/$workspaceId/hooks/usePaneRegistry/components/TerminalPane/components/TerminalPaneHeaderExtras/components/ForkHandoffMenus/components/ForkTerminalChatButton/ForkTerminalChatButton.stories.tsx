import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ForkTerminalChatButton } from "./ForkTerminalChatButton";

const source = {
	agentId: "claude",
	agentSessionId: "conversation-42",
	startedAt: 123,
};
const meta = {
	component: ForkTerminalChatButton,
	args: {
		binding: { ...source, lastEventType: "Stop" },
		onSwitch: fn(async () => {}),
	},
} satisfies Meta<typeof ForkTerminalChatButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {
	play: async ({ canvasElement, args }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Chat" }),
		);
		await expect(args.onSwitch).toHaveBeenCalledWith(source);
	},
};

export const Working: Story = {
	args: { binding: { ...source, lastEventType: "Start" } },
	play: async ({ canvasElement }) => {
		await expect(
			within(canvasElement).getByRole("button", { name: "Chat" }),
		).toBeDisabled();
	},
};

export const BeforeFirstMessage: Story = {
	args: {
		automatic: true,
		binding: { agentId: "codex", startedAt: 123, lastEventType: "Attached" },
	},
	play: async ({ canvasElement }) => {
		await expect(
			within(canvasElement).getByRole("button", { name: "Chat" }),
		).toBeDisabled();
	},
};
