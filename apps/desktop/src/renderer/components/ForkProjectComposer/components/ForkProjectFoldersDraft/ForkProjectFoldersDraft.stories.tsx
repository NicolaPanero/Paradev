import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ForkProjectFoldersDraft } from "./ForkProjectFoldersDraft";

const meta = {
	component: ForkProjectFoldersDraft,
	args: { paths: [], onChange: fn(), onBrowse: fn(), disabled: false },
	decorators: [
		(Story) => (
			<div className="w-[420px] p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta<typeof ForkProjectFoldersDraft>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Empty: Story = {};
export const Multiple: Story = {
	args: { paths: ["/home/dev/web", "/home/dev/api", "/home/dev/Design notes"] },
	play: async ({ canvasElement, args }) => {
		const canvas = within(canvasElement);
		const promote = canvas.getAllByRole("button", { name: "Make primary" })[0];
		if (!promote) throw new Error("Missing folder action");
		await userEvent.click(promote);
		expect(args.onChange).toHaveBeenCalledWith([
			"/home/dev/api",
			"/home/dev/web",
			"/home/dev/Design notes",
		]);
	},
};
export const Clone: Story = {
	args: { fixedMain: "storefront", paths: ["/home/dev/library"] },
};
