import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { ForkUltracodeMark } from "./components/ForkUltracodeMark";
import { ForkUltracodeToggle } from "./ForkUltracodeToggle";

const meta = {
	title: "Desktop/Chat/ForkUltracodeToggle",
	component: ForkUltracodeToggle,
	args: { label: "Ultracode", on: false },
	render: function Render(args) {
		const [on, setOn] = useState(args.on);
		return (
			<div className="w-72 rounded-xl border bg-popover p-1">
				<ForkUltracodeToggle
					{...args}
					on={on}
					onChange={args.onChange && setOn}
				/>
			</div>
		);
	},
} satisfies Meta<typeof ForkUltracodeToggle>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Off: Story = {
	args: { onChange: () => {} },
	play: async ({ canvasElement }) => {
		const toggle = within(canvasElement).getByRole("switch", {
			name: /Ultracode/,
		});
		await userEvent.click(toggle);
		await expect(toggle).toBeChecked();
	},
};

export const On: Story = { args: { on: true, onChange: () => {} } };

export const ChatStopped: Story = {
	args: { on: true },
	play: async ({ canvasElement }) => {
		await expect(within(canvasElement).getByRole("switch")).toBeDisabled();
	},
};

export const PillMark: Story = {
	render: () => <ForkUltracodeMark label="Ultracode" />,
};
