import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ForkConnection } from "@superset/shared/fork-integrations";
import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { StoryRouter } from "renderer/lib/storybook/StoryRouter";
import { fn } from "storybook/test";
import { ForkTicketTarget } from "./ForkTicketTarget";
import {
	bugTarget,
	forkTicketStoryClient,
	oneAccount,
	twoAccounts,
} from "./fixtures";

const meta = {
	component: ForkTicketTarget,
	args: { value: null, onChange: fn() },
	decorators: [
		(Story, { parameters }) => (
			<QueryClientProvider
				client={forkTicketStoryClient(parameters.accounts as ForkConnection[])}
			>
				<StoryRouter>
					<div className="max-w-md">
						<Story />
					</div>
				</StoryRouter>
			</QueryClientProvider>
		),
	],
	parameters: { accounts: oneAccount },
	render: function Render({ value: initial, onChange }) {
		const [value, setValue] = useState(initial);
		return (
			<ForkTicketTarget
				value={value}
				onChange={(next) => {
					onChange(next);
					setValue(next);
				}}
			/>
		);
	},
} satisfies Meta<typeof ForkTicketTarget>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RequiredFields: Story = { args: { value: bugTarget } };

export const FieldOnlyInJira: Story = {
	args: {
		value: {
			...bugTarget,
			issueTypeId: "11",
			issueTypeName: "Change request",
			fields: {},
		},
	},
};

export const SeveralAccounts: Story = { parameters: { accounts: twoAccounts } };

export const NoJiraAccount: Story = { parameters: { accounts: [] } };
