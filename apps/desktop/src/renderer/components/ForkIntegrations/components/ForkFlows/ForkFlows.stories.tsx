import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ContextType } from "react";
import { freezeTime } from "renderer/lib/storybook/freezeTime";
import { StoryRouter } from "renderer/lib/storybook/StoryRouter";
import { HostWorkspacesContext } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider/HostWorkspacesProvider";
import { LocalHostServiceContext } from "renderer/routes/_authenticated/providers/LocalHostServiceProvider/LocalHostServiceProvider";
import { expect, userEvent, within } from "storybook/test";
import { freeBot } from "../ForkBots/fixtures";
import {
	analyzingRun,
	askFixRun,
	doneRun,
	readyRun,
} from "./components/ForkFlowCard/fixtures";
import { ForkFlows } from "./ForkFlows";
import {
	botRule,
	flowRule,
	forkAutomationStoryClient,
	rule,
	scheduleRule,
} from "./fixtures";

const runs = [askFixRun, readyRun, analyzingRun, doneRun].map((run, index) => ({
	...run,
	id: `run-${index}`,
	ruleId: flowRule.id,
}));
const busy = () => forkAutomationStoryClient({ rules: [flowRule, rule], runs });

const localHost: ContextType<typeof LocalHostServiceContext> = {
	machineId: "machine",
	activeHostUrl: null,
	activeOrganizationId: "org",
	activeOrganizationName: "Acme",
	hostServiceStatus: "running",
	waitForHostReady: async () => null,
};
const hostWorkspaces = {
	workspaces: [],
} as unknown as ContextType<typeof HostWorkspacesContext>;
const shows =
	(text: RegExp) =>
	async ({ canvasElement }: { canvasElement: HTMLElement }) => {
		await expect(
			(await within(canvasElement).findAllByText(text))[0],
		).toBeVisible();
	};

const meta = {
	component: ForkFlows,
	beforeEach: () => freezeTime(new Date(askFixRun.updatedAt + 300_000)),
	parameters: { client: busy },
	decorators: [
		(Story, { parameters }) => (
			<StoryRouter>
				<QueryClientProvider client={parameters.client()}>
					<LocalHostServiceContext.Provider value={localHost}>
						<HostWorkspacesContext.Provider value={hostWorkspaces}>
							<div className="flex h-screen">
								<Story />
							</div>
						</HostWorkspacesContext.Provider>
					</LocalHostServiceContext.Provider>
				</QueryClientProvider>
			</StoryRouter>
		),
	],
	args: { search: {} },
} satisfies Meta<typeof ForkFlows>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Activity: Story = { play: shows(/Is this the right fix/) };
export const YourFlows: Story = {
	args: { search: { tab: "flows" } },
	play: shows(/Support triage/),
};
export const History: Story = {
	args: { search: { tab: "history" } },
	play: shows(/Done/),
};
export const FirstFlow: Story = {
	parameters: { client: () => forkAutomationStoryClient({ rules: [] }) },
	play: shows(/Where does it start|Sentry/),
};
export const EditAFlow: Story = {
	args: { search: { edit: flowRule.id } },
	play: shows(/Which errors/),
};
export const NewManualFlow: Story = {
	args: { search: { edit: "new", start: "manual" } },
	play: async ({ canvasElement }) => {
		const page = within(canvasElement);
		await userEvent.click(page.getByText("Do everything"));
		await expect(
			page.getByRole("radio", { name: /Do everything/ }),
		).toBeChecked();
	},
};
export const EditASchedule: Story = {
	args: { search: { edit: scheduleRule.id } },
	parameters: {
		client: () =>
			forkAutomationStoryClient({ rules: [scheduleRule], bots: [freeBot] }),
	},
	play: async ({ canvasElement }) => {
		const page = within(canvasElement);
		const [weekdays, saturday] = await page.findAllByRole("group", {
			name: "Days and times",
		});
		if (!weekdays || !saturday) throw new Error("Two groups of days");
		await userEvent.click(
			within(weekdays).getByRole("button", { name: "Add a time" }),
		);
		await expect(within(weekdays).getByLabelText("Time 3")).toHaveValue(
			"15:00",
		);
		await expect(within(saturday).getByLabelText("Every")).toHaveValue(30);
		await expect(page.getByText("Runs on a full day: 7")).toBeVisible();
		await userEvent.click(page.getByRole("button", { name: "Add other days" }));
		await expect(page.getByText("Choose the days.")).toBeVisible();
	},
};
export const WakesABot: Story = {
	args: { search: { edit: "new", start: "sentry" } },
	parameters: {
		client: () =>
			forkAutomationStoryClient({ rules: [botRule], bots: [freeBot] }),
	},
	play: async ({ canvasElement }) => {
		const page = within(canvasElement);
		await expect(
			await page.findByText("How much does it do by itself?"),
		).toBeVisible();
		await userEvent.click(
			page.getByRole("radio", { name: /One of your bots/ }),
		);
		await expect(page.getByRole("combobox", { name: "Bot" })).toHaveValue(
			freeBot.id,
		);
		await expect(page.queryByText("How much does it do by itself?")).toBeNull();
		await expect(page.getByLabelText("Instructions")).toHaveValue(
			botRule.prompt,
		);
	},
};
