import type { Meta, StoryObj } from "@storybook/react-vite";
import { freezeTime } from "renderer/lib/storybook/freezeTime";
import { expect, fn, userEvent, within } from "storybook/test";
import { askingBot, FORK_BOTS_NOW, freeBot, pausedBot } from "../../fixtures";
import { ForkBotCard } from "./ForkBotCard";

const meta = {
	component: ForkBotCard,
	beforeEach: () => freezeTime(new Date(FORK_BOTS_NOW)),
	decorators: [
		(Story) => (
			<div className="max-w-md">
				<Story />
			</div>
		),
	],
	args: { bot: freeBot, onOpen: fn() },
} satisfies Meta<typeof ForkBotCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Free: Story = {
	play: async ({ canvasElement, args }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: /Ada/ }),
		);
		await expect(args.onOpen).toHaveBeenCalledOnce();
	},
};
export const AtWork: Story = { args: { bot: askingBot } };
export const Paused: Story = { args: { bot: pausedBot } };
export const Limited: Story = {
	args: {
		bot: {
			...freeBot,
			state: "limited",
			limitResetsAt: FORK_BOTS_NOW + 7_200_000,
		},
	},
};
export const TriesAgain: Story = {
	args: {
		bot: { ...freeBot, queued: 1, retryAt: FORK_BOTS_NOW + 300_000 },
	},
};
