import type { Meta, StoryObj } from "@storybook/react-vite";
import { freezeTime } from "renderer/lib/storybook/freezeTime";
import { StoryRouter } from "renderer/lib/storybook/StoryRouter";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { ForkFlowCard } from "./ForkFlowCard";
import {
	analyzingRun,
	askFixRun,
	askTicketRun,
	doneRun,
	failedCheckRun,
	questionRun,
	readyRun,
} from "./fixtures";

const meta = {
	component: ForkFlowCard,
	beforeEach: () => freezeTime(new Date(askTicketRun.updatedAt + 300_000)),
	args: {
		run: askTicketRun,
		busy: false,
		onAct: fn(),
		onOpenChat: fn(),
		onOpenPullRequest: fn(() => true),
	},
	decorators: [
		(Story) => (
			<StoryRouter>
				<div className="mx-auto max-w-3xl">
					<Story />
				</div>
			</StoryRouter>
		),
	],
} satisfies Meta<typeof ForkFlowCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const AsksForTheTicket: Story = {
	play: async ({ canvasElement, args }) => {
		const card = within(canvasElement);
		const title = card.getByRole("textbox", { name: "Ticket title" });
		await userEvent.clear(title);
		await userEvent.type(title, "Open tickets have no date");
		await userEvent.click(
			card.getByRole("button", { name: "Create the ticket" }),
		);
		await expect(args.onAct).toHaveBeenCalledWith({
			action: "approve",
			ticket: {
				summary: "Open tickets have no date",
				description: askTicketRun.draft?.description,
			},
		});
	},
};

export const Analysing: Story = { args: { run: analyzingRun } };

export const AsksForTheFix: Story = {
	args: { run: askFixRun },
	play: async ({ canvasElement, args }) => {
		const card = within(canvasElement);
		await expect(
			card.queryByRole("button", { name: /Approve everything/ }),
		).toBeNull();
		await userEvent.click(
			card.getByRole("button", { name: "Send back to the analysis" }),
		);
		await expect(args.onAct).not.toHaveBeenCalled();
		await expect(card.getByRole("textbox")).toHaveFocus();
		await userEvent.keyboard("Look at the email too");
		await userEvent.click(
			card.getByRole("button", { name: "Make the change" }),
		);
		await expect(args.onAct).toHaveBeenCalledWith({
			action: "approve",
			note: "Look at the email too",
		});
	},
};

export const NeedsAnAnswer: Story = { args: { run: questionRun } };

export const CheckFails: Story = { args: { run: failedCheckRun } };

export const ReadyToMerge: Story = {
	args: { run: readyRun, highlighted: true },
	play: async ({ canvasElement, args }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Merge" }),
		);
		const dialog = within(document.body);
		await waitFor(() =>
			expect(
				dialog.getByRole("combobox", { name: "Merge method" }),
			).toHaveValue("squash"),
		);
		await userEvent.click(
			dialog.getByRole("button", { name: "Confirm merge" }),
		);
		await expect(args.onAct).toHaveBeenCalledWith({
			action: "merge",
			method: "squash",
		});
	},
};

export const Refused: Story = {
	args: {
		run: readyRun,
		error: "The pull request changed. Refresh it before merging.",
	},
};

export const Merged: Story = { args: { run: doneRun } };
