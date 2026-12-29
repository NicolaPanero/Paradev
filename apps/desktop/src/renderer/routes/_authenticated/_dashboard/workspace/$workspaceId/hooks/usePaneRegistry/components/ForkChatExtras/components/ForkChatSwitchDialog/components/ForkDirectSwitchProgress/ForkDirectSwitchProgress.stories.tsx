import type { Meta, StoryObj } from "@storybook/react-vite";
import { Dialog, DialogContent } from "@superset/ui/dialog";
import { expect, fn, userEvent, within } from "storybook/test";
import { ForkDirectSwitchProgress } from "./ForkDirectSwitchProgress";

const meta = {
	title: "Desktop/Chat/ForkDirectSwitchProgress",
	component: ForkDirectSwitchProgress,
	args: { summary: "Codex · GPT-5.6 Sol · High", onCancel: fn() },
	render: (args) => (
		<Dialog open>
			<DialogContent className="sm:max-w-sm" showCloseButton={false}>
				<ForkDirectSwitchProgress {...args} />
			</DialogContent>
		</Dialog>
	),
} satisfies Meta<typeof ForkDirectSwitchProgress>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Converting: Story = {
	play: async ({ args }) => {
		await userEvent.click(
			within(document.body).getByRole("button", { name: "Cancel" }),
		);
		await expect(args.onCancel).toHaveBeenCalled();
	},
};
