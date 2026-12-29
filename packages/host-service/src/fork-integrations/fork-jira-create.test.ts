import { expect, test } from "bun:test";
import type {
	ForkConnection,
	ForkTask,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import type { ForkJiraProvider } from "./fork-jira";
import {
	forkCreateTicket,
	forkFindTicket,
	forkTicketFields,
	forkTicketTypes,
} from "./fork-jira-create";

const field = (fieldId: string, values = {}) => ({
	fieldId,
	name: fieldId,
	required: true,
	hasDefaultValue: false,
	...values,
});
const FIELDS = [
	field("summary"),
	field("reporter"),
	field("priority", { hasDefaultValue: true }),
	field("customfield_1", { required: false }),
	field("customfield_2", {
		name: "Module",
		schema: { type: "array", items: "option", custom: "x:multiselect" },
		allowedValues: [{ id: "10", value: "Cart", self: "https://jira/10" }],
	}),
	field("customfield_3", {
		name: "Steps",
		schema: { type: "string", custom: "x:textarea" },
	}),
];
const target = {
	connectionId: "jira",
	projectKey: "APP",
	issueTypeId: "1",
	fields: { customfield_2: [{ id: "10" }] },
};
const ticket = (key: string, values: Partial<ForkTask> = {}): ForkTask => ({
	id: key,
	key,
	connectionId: "jira",
	title: key,
	description: "",
	url: `https://acme.atlassian.net/browse/${key}`,
	status: { id: "1", name: "To Do", category: "new" },
	priority: null,
	assignee: null,
	labels: [],
	...values,
});

function jira(
	respond: (path: string, method: string) => unknown,
	tickets: ForkTask[] = [],
) {
	const calls: { path: string; method: string; body?: unknown }[] = [];
	const searches: string[] = [];
	return {
		calls,
		searches,
		provider: {
			assert: () => ({ site: "https://acme.atlassian.net" }) as ForkConnection,
			api: {
				request: async (
					_id: string,
					path: string,
					method = "GET",
					body?: unknown,
				) => {
					calls.push({ path, method, body });
					return respond(path, method);
				},
			},
			get: async (_id: string, key: string) => {
				const found = tickets.find((entry) => entry.key === key);
				if (!found) throw new TRPCError({ code: "BAD_GATEWAY" });
				return found;
			},
			list: async (_id: string, jql: string) => {
				searches.push(jql);
				return { items: tickets };
			},
		} as unknown as ForkJiraProvider,
	};
}

test("ticket types are read page after page, without subtasks", async () => {
	const pages = [
		[{ id: "1", name: "Bug" }],
		[{ id: "2", name: "Sub-task", subtask: true }],
	];
	const { provider, calls } = jira(() => ({
		total: 2,
		issueTypes: pages[calls.length - 1],
	}));
	expect(await forkTicketTypes(provider, "jira", "APP")).toEqual([
		{ id: "1", name: "Bug" },
	]);
	expect(calls.map((call) => call.path)).toEqual([
		"/rest/api/3/issue/createmeta/APP/issuetypes?startAt=0&maxResults=100",
		"/rest/api/3/issue/createmeta/APP/issuetypes?startAt=1&maxResults=100",
	]);
});

test("only the fields Jira requires and does not fill in are asked", async () => {
	const { provider } = jira(() => ({ total: FIELDS.length, fields: FIELDS }));
	expect(await forkTicketFields(provider, "jira", "APP", "1")).toEqual([
		{
			id: "customfield_2",
			name: "Module",
			required: true,
			schema: { type: "array", items: "option", custom: "x:multiselect" },
			allowedValues: [{ id: "10", name: undefined, value: "Cart" }],
		},
		{
			id: "customfield_3",
			name: "Steps",
			required: true,
			schema: { type: "string", items: undefined, custom: "x:textarea" },
		},
	]);
});

test("a ticket is created with the saved values and a formatted text", async () => {
	const { provider, calls } = jira(
		(_path, method) =>
			method === "POST"
				? { id: "9", key: "APP-9" }
				: { total: FIELDS.length, fields: FIELDS },
		[ticket("APP-9")],
	);
	const created = await forkCreateTicket(provider, target, {
		summary: `Cart\n fails ${"x".repeat(300)}`,
		description: "**Broken**",
		fields: { customfield_3: "Open the cart" },
	});
	expect(created.key).toBe("APP-9");
	const { fields } = calls.at(-1)?.body as {
		fields: Record<string, unknown> & { summary: string };
	};
	expect(fields).toMatchObject({
		project: { key: "APP" },
		issuetype: { id: "1" },
		customfield_2: [{ id: "10" }],
		customfield_3: { type: "doc" },
		description: { type: "doc" },
	});
	expect(fields.summary).toStartWith("Cart fails x");
	expect(fields.summary).toHaveLength(255);
});

test("a refused value names the field as Jira shows it", async () => {
	const { provider } = jira((_path, method) => {
		if (method === "POST")
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: "customfield_2: Module is required.",
				cause: { errors: { customfield_2: "Module is required." } },
			});
		return { total: FIELDS.length, fields: FIELDS };
	});
	await expect(
		forkCreateTicket(
			provider,
			{ ...target, fields: {} },
			{ summary: "Cart", description: "" },
		),
	).rejects.toThrow("Module: Module is required.");
});

test("a ticket that cannot be read after its creation is still returned", async () => {
	const { provider } = jira(() => ({ id: "9", key: "APP-9" }));
	expect(
		await forkCreateTicket(
			provider,
			{ ...target, fields: {} },
			{ summary: "Cart fails", description: "Text" },
		),
	).toMatchObject({
		key: "APP-9",
		title: "Cart fails",
		url: "https://acme.atlassian.net/browse/APP-9",
	});
});

test("a ticket is found only when it really names the text, open ones first", async () => {
	const { provider, searches } = jira(
		() => null,
		[
			ticket("T-3", { title: "WEB-12 and MY-WEB-1 fail" }),
			ticket("T-2", {
				description: "Sentry: WEB-1.",
				status: { id: "3", name: "Done", category: "done" },
			}),
			ticket("T-1", { title: "WEB-1 again" }),
		],
	);
	expect((await forkFindTicket(provider, "jira", "T", "WEB-1"))?.key).toBe(
		"T-1",
	);
	expect(searches).toEqual([
		'project = "T" AND text ~ "\\"WEB-1\\"" ORDER BY created DESC',
	]);
	expect(await forkFindTicket(provider, "jira", "T", "WEB-2")).toBeNull();
});
