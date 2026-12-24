import {
	FORK_INTEGRATIONS_VERSION,
	type ForkConnection,
	type ForkFlowTicketTarget,
} from "@superset/shared/fork-integrations";
import { QueryClient } from "@tanstack/react-query";
import type { TransitionField } from "../ForkTransitionFields/ForkTransitionFields";

function account(id: string, site: string): ForkConnection {
	return {
		id,
		provider: "jira",
		mode: "token",
		label: "Jira",
		site,
		identity: { id, login: "ada", name: "Ada Rossi", avatarUrl: null },
		enabled: true,
		state: "connected",
		source: null,
		error: null,
		verifiedAt: 1700000000000,
		expiresAt: null,
		brokerUrl: null,
	};
}
const fields: Record<string, TransitionField[]> = {
	"10": [
		{
			id: "customfield_1",
			name: "Module",
			required: true,
			schema: { type: "array", items: "option" },
			allowedValues: ["Billing", "Checkout", "Reports"].map((value) => ({
				id: value,
				value,
			})),
		},
		{
			id: "customfield_2",
			name: "Customer",
			required: true,
			schema: { type: "option" },
			allowedValues: Array.from({ length: 240 }, (_, index) => ({
				id: String(index),
				value: `Customer ${index + 1}`,
			})),
		},
	],
	"11": [
		{
			id: "customfield_3",
			name: "Area and team",
			required: true,
			schema: { type: "option-with-child", custom: "jira:cascadingselect" },
		},
	],
};

export const bugTarget: ForkFlowTicketTarget = {
	connectionId: "acme",
	projectKey: "APP",
	issueTypeId: "10",
	issueTypeName: "Bug",
	fields: {
		customfield_1: [{ id: "Checkout" }],
		customfield_2: { id: "6" },
	},
};
export const oneAccount = [account("acme", "https://acme.atlassian.net")];
export const twoAccounts = [
	...oneAccount,
	account("labs", "https://acme-labs.atlassian.net"),
];

export function forkTicketStoryClient(connections: ForkConnection[]) {
	const client = new QueryClient();
	const base = ["fork-integrations", null];
	client.setQueryData([...base, "connections"], {
		version: FORK_INTEGRATIONS_VERSION,
		connections,
	});
	client.setQueryData(
		[...base, "jira-projects", "acme"],
		[{ id: "1", key: "APP", name: "Customer portal" }],
	);
	client.setQueryData(
		[...base, "ticket-types", "acme", "APP"],
		[
			{ id: "10", name: "Bug" },
			{ id: "11", name: "Change request" },
		],
	);
	for (const [type, list] of Object.entries(fields))
		client.setQueryData([...base, "ticket-fields", "acme", "APP", type], list);
	return client;
}
