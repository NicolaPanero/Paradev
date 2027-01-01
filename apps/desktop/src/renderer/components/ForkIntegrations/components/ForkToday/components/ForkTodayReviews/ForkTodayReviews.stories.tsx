import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StoryRouter } from "renderer/lib/storybook/StoryRouter";
import { expect, within } from "storybook/test";
import { ForkTodayReviews } from "./ForkTodayReviews";

function client(warnings: { repository: string; kind: string }[]) {
	const queries = new QueryClient();
	const base = ["fork-integrations", null];
	queries.setQueryData([...base, "automation-projects"], [{ id: "p" }]);
	queries.setQueryData([...base, "today-reviews", ["p"]], {
		pullRequests: [],
		warnings,
	});
	return queries;
}

const meta = {
	component: ForkTodayReviews,
	parameters: { warnings: [] },
	decorators: [
		(Story, { parameters }) => (
			<QueryClientProvider client={client(parameters.warnings)}>
				<StoryRouter>
					<div className="max-w-xl">
						<Story />
					</div>
				</StoryRouter>
			</QueryClientProvider>
		),
	],
} satisfies Meta<typeof ForkTodayReviews>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NothingToReview: Story = {
	play: async ({ canvasElement }) => {
		await expect(
			within(canvasElement).getByText("No review requested."),
		).toBeVisible();
	},
};
export const RepositoryNotRead: Story = {
	parameters: { warnings: [{ repository: "team/app", kind: "request" }] },
	play: async ({ canvasElement }) => {
		const panel = within(canvasElement);
		await expect(
			panel.getByText("Could not load pull requests for team/app."),
		).toBeVisible();
		await expect(panel.queryByText("No review requested.")).toBeNull();
	},
};
