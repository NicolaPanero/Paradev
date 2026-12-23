import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { ForkOptionPicker } from "./ForkOptionPicker";

const meta = {
	component: ForkOptionPicker,
	args: {
		id: "projects",
		options: Array.from({ length: 140 }, (_, index) => ({
			value: `store-${index + 1}`,
			label: `Store ${index + 1}`,
			detail: `store-${index + 1}`,
		})),
		value: [],
		onChange: fn(),
		multiple: true,
		placeholder: "All projects",
	},
	decorators: [
		(Story) => (
			<div className="w-80">
				<Story />
			</div>
		),
	],
} satisfies Meta<typeof ForkOptionPicker>;
export default meta;
type Story = StoryObj<typeof meta>;

async function open(canvas: HTMLElement) {
	await userEvent.click(within(canvas).getByRole("combobox"));
	await waitFor(() =>
		expect(
			within(document.body).getByPlaceholderText("Search..."),
		).toHaveFocus(),
	);
}

export const NothingChosen: Story = {};

export const SeveralChosen: Story = {
	args: {
		value: ["store-7", "store-120", "store-33", "store-41", "closed-store"],
	},
	play: ({ canvasElement }) => open(canvasElement),
};

export const LoadFailed: Story = {
	args: {
		options: [],
		error: "The service could not be reached",
		onRetry: fn(),
	},
	play: ({ canvasElement }) => open(canvasElement),
};
