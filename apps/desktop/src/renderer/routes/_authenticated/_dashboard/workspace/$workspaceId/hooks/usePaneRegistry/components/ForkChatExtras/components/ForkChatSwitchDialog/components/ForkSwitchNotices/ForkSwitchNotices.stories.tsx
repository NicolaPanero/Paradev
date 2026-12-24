import type { Meta, StoryObj } from "@storybook/react-vite";
import { ForkSwitchNotices } from "./ForkSwitchNotices";

const meta = {
	title: "Desktop/Chat/ForkSwitchNotices",
	component: ForkSwitchNotices,
	args: { backgroundWork: false, queuedMessages: false },
	decorators: [
		(Story) => (
			<div className="w-96">
				<Story />
			</div>
		),
	],
} satisfies Meta<typeof ForkSwitchNotices>;
export default meta;
type Story = StoryObj<typeof meta>;

export const BackgroundWork: Story = { args: { backgroundWork: true } };
export const QueuedMessages: Story = { args: { queuedMessages: true } };
export const Both: Story = {
	args: { backgroundWork: true, queuedMessages: true },
};
