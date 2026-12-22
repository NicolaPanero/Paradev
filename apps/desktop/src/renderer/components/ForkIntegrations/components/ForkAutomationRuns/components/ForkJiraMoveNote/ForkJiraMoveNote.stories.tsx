import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { ForkJiraMoveNote } from "./ForkJiraMoveNote";

const meta = {
	component: ForkJiraMoveNote,
	args: { move: { outcome: "moved", status: "In Progress" } },
} satisfies Meta<typeof ForkJiraMoveNote>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Moved: Story = {};
export const Reasons: Story = {
	render: () => (
		<div className="space-y-2">
			{(
				[
					"already",
					"started",
					"done",
					"no_transition",
					"needs_fields",
					"failed",
				] as const
			).map((outcome) => (
				<ForkJiraMoveNote
					key={outcome}
					move={{ outcome, status: "Backlog", detail: "HTTP 503" }}
				/>
			))}
		</div>
	),
	play: async ({ canvasElement }) => {
		await expect(
			within(canvasElement).getByText(
				/workflow does not allow this move from Backlog/,
			),
		).toBeVisible();
	},
};
