import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	createMemoryHistory,
	createRootRoute,
	createRouter,
	RouterContextProvider,
} from "@tanstack/react-router";
import { expect, userEvent, within } from "storybook/test";
import { ForkJiraAutomations } from "./ForkJiraAutomations";
import { forkAutomationStoryClient } from "./fixtures";

const meta = {
	component: ForkJiraAutomations,
	args: { connectionId: "jira", jql: "project = APP", initialFilters: {} },
	decorators: [
		(Story) => {
			const router = createRouter({
				routeTree: createRootRoute(),
				history: createMemoryHistory(),
			});
			return (
				<QueryClientProvider client={forkAutomationStoryClient()}>
					<RouterContextProvider router={router}>
						<Story />
					</RouterContextProvider>
				</QueryClientProvider>
			);
		},
	],
} satisfies Meta<typeof ForkJiraAutomations>;
export default meta;
type Story = StoryObj<typeof meta>;
async function openPanel(canvas: HTMLElement) {
	await userEvent.click(
		within(canvas).getByRole("button", { name: /Automations/ }),
	);
	return within(await within(document.body).findByRole("dialog"));
}
export const Rules: Story = {
	play: async ({ canvasElement }) => {
		await openPanel(canvasElement);
	},
};
export const RuleQueue: Story = {
	play: async ({ canvasElement }) => {
		const panel = await openPanel(canvasElement);
		await userEvent.click(panel.getByRole("button", { name: "Runs" }));
		await expect(panel.getByRole("combobox", { name: "Rules" })).toHaveValue(
			"triage",
		);
		await userEvent.selectOptions(
			panel.getByRole("combobox", { name: "Status" }),
			"queued",
		);
		await expect(panel.getAllByText(/Project limit reached/)).toHaveLength(3);
	},
};
export const ProjectWorkflow: Story = {
	args: { fromSettings: true },
	play: async ({ canvasElement }) => {
		const panel = await openPanel(canvasElement);
		await userEvent.click(panel.getByRole("tab", { name: "Workflows" }));
		await expect(
			panel.getByRole("combobox", { name: /Automation started/ }),
		).toHaveTextContent("Keep unchanged");
	},
};
