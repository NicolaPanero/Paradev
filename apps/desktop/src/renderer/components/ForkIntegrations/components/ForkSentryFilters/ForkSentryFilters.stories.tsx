import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { fn } from "storybook/test";
import { ForkSentryFilters } from "./ForkSentryFilters";
import { forkSentryStoryClient, portalSearch, writtenSearch } from "./fixtures";

const meta = {
	component: ForkSentryFilters,
	args: { connectionId: "sentry", value: portalSearch, onChange: fn() },
	decorators: [
		(Story) => (
			<QueryClientProvider client={forkSentryStoryClient()}>
				<div className="max-w-2xl">
					<Story />
				</div>
			</QueryClientProvider>
		),
	],
	render: function Render({ value: initial, onChange, ...args }) {
		const [value, setValue] = useState(initial);
		return (
			<ForkSentryFilters
				{...args}
				value={value}
				onChange={(next) => {
					onChange(next);
					setValue(next);
				}}
			/>
		);
	},
} satisfies Meta<typeof ForkSentryFilters>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Filters: Story = {};

export const WrittenSearch: Story = { args: { value: writtenSearch } };
