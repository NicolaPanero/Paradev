import type { Meta, StoryObj } from "@storybook/react-vite";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from "@superset/ui/dropdown-menu";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { expect, userEvent, within } from "storybook/test";
import { ForkAutoCompactMenu } from "./ForkAutoCompactMenu";

const HOST_URL = "http://localhost:4000";

type Setting = {
	unit: "percent" | "tokens";
	min: number;
	value: number | null;
	configured: number | null;
};

function OpenMenu({
	setting,
	threshold,
}: {
	setting: Setting;
	threshold: number | null;
}) {
	const [client] = useState(() => {
		const queryClient = new QueryClient({
			defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
		});
		queryClient.setQueryData(
			["fork-auto-compact", HOST_URL, "claude", "configured"],
			setting,
		);
		queryClient.setQueryDefaults(["fork-auto-compact-threshold"], {
			initialData: threshold,
		});
		return queryClient;
	});
	return (
		<QueryClientProvider client={client}>
			<DropdownMenu open modal={false}>
				<DropdownMenuTrigger className="m-6">Opus 5.6</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="w-64">
					<ForkAutoCompactMenu
						target={{ hostUrl: HOST_URL, agent: "claude", model: "opus" }}
					/>
				</DropdownMenuContent>
			</DropdownMenu>
		</QueryClientProvider>
	);
}

const claude = { unit: "tokens", min: 67_000, configured: null } as const;

const meta = {
	component: OpenMenu,
	args: { setting: { ...claude, value: null }, threshold: 367_000 },
} satisfies Meta<typeof OpenMenu>;
export default meta;
type Story = StoryObj<typeof meta>;

const openSubmenu = async () => {
	const body = within(document.body);
	const row = await body.findByRole("menuitem", { name: /Auto-compact/ });
	row.focus();
	await userEvent.keyboard("{ArrowRight}");
	return { body, row, input: await body.findByRole("spinbutton") };
};

export const ClaudeDefault: Story = {
	play: async () => {
		const { body, row, input } = await openSubmenu();
		await expect(row).toHaveTextContent("Default · 367,000");
		await expect(input).toHaveValue(367_000);
		await userEvent.clear(input);
		await userEvent.type(input, "50000");
		await expect(body.getByRole("button", { name: "Save" })).toBeDisabled();
	},
};

export const ChosenTokens: Story = {
	args: { setting: { ...claude, value: 300_000 } },
	play: async () => {
		const { row } = await openSubmenu();
		await expect(row).toHaveTextContent(/Auto-compact300,000$/);
	},
};

export const DefaultNotKnownYet: Story = { args: { threshold: null } };

export const PercentageFromOlderVersion: Story = {
	args: { setting: { ...claude, unit: "percent", min: 1, value: 60 } },
};
