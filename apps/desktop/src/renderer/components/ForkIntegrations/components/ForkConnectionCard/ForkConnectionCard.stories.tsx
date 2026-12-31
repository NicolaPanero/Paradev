import type { Meta, StoryObj } from "@storybook/react-vite";
import {
	FORK_INTEGRATIONS_VERSION,
	type ForkConnection,
} from "@superset/shared/fork-integrations";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fn, userEvent, within } from "storybook/test";
import { ForkConnectionCard } from "./ForkConnectionCard";

const account: ForkConnection = {
	id: "sentry",
	provider: "sentry",
	mode: "token",
	label: "Sentry",
	site: "https://us.sentry.io",
	identity: { id: "1", login: "acme", name: "Acme Travel", avatarUrl: null },
	enabled: true,
	state: "connected",
	source: null,
	error: null,
	verifiedAt: 1700000000000,
	expiresAt: null,
	brokerUrl: null,
};

const meta = {
	component: ForkConnectionCard,
	args: {
		provider: "sentry",
		brokerUrl: "",
		onOAuth: fn(),
		onSetupOAuth: fn(),
	},
	parameters: { connections: [] },
	decorators: [
		(Story, { parameters }) => {
			const client = new QueryClient();
			client.setQueryData(["fork-integrations", null, "connections"], {
				version: FORK_INTEGRATIONS_VERSION,
				connections: parameters.connections,
			});
			return (
				<QueryClientProvider client={client}>
					<div className="max-w-2xl rounded-lg border">
						<Story />
					</div>
				</QueryClientProvider>
			);
		},
	],
} satisfies Meta<typeof ForkConnectionCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const SentryTokenForm: Story = {
	play: async ({ canvasElement }) => {
		await userEvent.click(
			within(canvasElement).getByRole("button", { name: "Connect" }),
		);
	},
};

export const SentryConnected: Story = {
	parameters: { connections: [account] },
};

export const SentryTokenExpired: Story = {
	parameters: {
		connections: [
			{
				...account,
				state: "expired",
				error: "Sentry does not accept this token",
			},
		],
	},
};

const jira: ForkConnection = {
	...account,
	id: "jira",
	provider: "jira",
	label: "Jira",
	site: "https://acme.atlassian.net",
	identity: { id: "2", login: "sam", name: "Sam", avatarUrl: null },
};

export const JiraConnected: Story = {
	args: { provider: "jira" },
	parameters: { connections: [jira] },
};

export const JiraOpenToAgents: Story = {
	args: { provider: "jira" },
	parameters: { connections: [{ ...jira, agentAccess: true }] },
};

export const BitbucketConnected: Story = {
	args: { provider: "bitbucket" },
	parameters: {
		connections: [
			{
				...jira,
				id: "bitbucket",
				provider: "bitbucket",
				label: "Bitbucket",
				site: null,
			},
		],
	},
};
