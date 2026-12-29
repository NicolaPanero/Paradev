import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { fewErrors } from "../../fixtures";
import { ForkSentryPreview } from "./ForkSentryPreview";

const meta = {
	component: ForkSentryPreview,
	decorators: [
		(Story) => (
			<div className="max-w-2xl">
				<Story />
			</div>
		),
	],
} satisfies Meta<typeof ForkSentryPreview>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = {};

export const NoErrors: Story = {
	args: { preview: { items: [], total: 0, more: false, week: 0 } },
};

export const FewErrors: Story = { args: { preview: fewErrors } };

export const NextSearchLoading: Story = {
	args: { preview: fewErrors, isStale: true },
};

export const ManyNewErrors: Story = {
	args: { preview: { ...fewErrors, total: 64, week: 41 } },
};

export const TooManyErrors: Story = {
	args: { preview: { ...fewErrors, total: 100, more: true, week: 100 } },
};

export const WrongSearch: Story = {
	args: {
		error: 'Error parsing search query: "in" syntax invalid for "is" search',
		onRetry: fn(),
	},
};
