import type {
	ForkFlowTicketTarget,
	ForkTask,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import { markdownToAdf } from "./fork-adf";
import type { ForkJiraProvider } from "./fork-jira";
import {
	forkJiraTransitionError,
	forkJiraTransitionFields,
} from "./fork-jira-transition-fields";

export interface ForkTicketField {
	id: string;
	name: string;
	required: boolean;
	schema?: { type: string; items?: string; custom?: string };
	allowedValues?: { id?: string; name?: string; value?: string }[];
}
export interface ForkCreateField extends Omit<ForkTicketField, "id"> {
	fieldId: string;
	hasDefaultValue?: boolean;
}

/** The fields the app fills in by itself, and the reporter, who is the account. */
const OWN_FIELDS = [
	"summary",
	"description",
	"project",
	"issuetype",
	"reporter",
];
const SUMMARY_LENGTH = 255;

export async function forkCreateMetadata<T>(
	jira: ForkJiraProvider,
	connectionId: string,
	path: string,
	key: "issueTypes" | "fields",
): Promise<T[]> {
	jira.assert(connectionId);
	const rows: T[] = [];
	for (;;) {
		const page = await jira.api
			.request<{ total?: number } & Partial<Record<typeof key, T[]>>>(
				connectionId,
				`/rest/api/3/issue/createmeta/${path}?startAt=${rows.length}&maxResults=100`,
			)
			.catch((error: unknown) => {
				if (error instanceof TRPCError && error.code === "NOT_FOUND")
					throw new TRPCError({
						code: "NOT_FOUND",
						message:
							"This account cannot create tickets of this type in this Jira project",
						cause: error.cause,
					});
				throw error;
			});
		const values = page[key] ?? [];
		rows.push(...values);
		if (values.length === 0 || rows.length >= (page.total ?? 0)) return rows;
	}
}

export async function forkTicketTypes(
	jira: ForkJiraProvider,
	connectionId: string,
	projectKey: string,
): Promise<{ id: string; name: string }[]> {
	const types = await forkCreateMetadata<{
		id: string;
		name: string;
		subtask?: boolean;
	}>(
		jira,
		connectionId,
		`${encodeURIComponent(projectKey)}/issuetypes`,
		"issueTypes",
	);
	return types
		.filter((type) => !type.subtask)
		.map(({ id, name }) => ({ id, name }));
}

export function forkCreateFields(
	jira: ForkJiraProvider,
	connectionId: string,
	projectKey: string,
	issueTypeId: string,
): Promise<ForkCreateField[]> {
	return forkCreateMetadata<ForkCreateField>(
		jira,
		connectionId,
		`${encodeURIComponent(projectKey)}/issuetypes/${encodeURIComponent(issueTypeId)}`,
		"fields",
	);
}

export function forkIsAskedField(field: ForkCreateField): boolean {
	return (
		field.required &&
		!field.hasDefaultValue &&
		!OWN_FIELDS.includes(field.fieldId)
	);
}

/** The fields Jira wants for a new ticket and does not fill in by itself. */
export async function forkTicketFields(
	jira: ForkJiraProvider,
	connectionId: string,
	projectKey: string,
	issueTypeId: string,
): Promise<ForkTicketField[]> {
	const fields = await forkCreateFields(
		jira,
		connectionId,
		projectKey,
		issueTypeId,
	);
	return fields
		.filter(forkIsAskedField)
		.map(({ fieldId, name, required, schema, allowedValues }) => ({
			id: fieldId,
			name,
			required,
			...(schema
				? {
						schema: {
							type: schema.type,
							items: schema.items,
							custom: schema.custom,
						},
					}
				: {}),
			...(allowedValues
				? {
						allowedValues: allowedValues.map(({ id, name, value }) => ({
							id,
							name,
							value,
						})),
					}
				: {}),
		}));
}

export async function forkCreateTicket(
	jira: ForkJiraProvider,
	target: ForkFlowTicketTarget,
	input: {
		summary: string;
		description: string;
		fields?: Record<string, unknown>;
	},
): Promise<ForkTask> {
	const { connectionId, projectKey, issueTypeId } = target;
	const { site } = jira.assert(connectionId);
	const summary = input.summary
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, SUMMARY_LENGTH);
	const values = { ...target.fields, ...input.fields };
	const loadFields = async () =>
		(await forkCreateFields(jira, connectionId, projectKey, issueTypeId)).map(
			({ fieldId, ...field }) => ({ ...field, id: fieldId }),
		);
	const known = Object.keys(values).length > 0 ? await loadFields() : [];
	let created: { id: string; key: string };
	try {
		created = await jira.api.request<{ id: string; key: string }>(
			connectionId,
			"/rest/api/3/issue",
			"POST",
			{
				fields: {
					...forkJiraTransitionFields(values, known),
					project: { key: projectKey },
					issuetype: { id: issueTypeId },
					summary,
					...(input.description
						? { description: markdownToAdf(input.description) }
						: {}),
				},
			},
		);
	} catch (error) {
		throw forkJiraTransitionError(
			error,
			known.length > 0 ? known : await loadFields().catch(() => []),
		);
	}
	// The ticket exists now: an error here would make the caller create it again.
	return jira.get(connectionId, created.key).catch(() => ({
		id: created.id,
		key: created.key,
		connectionId,
		title: summary,
		description: input.description,
		url: `${site}/browse/${encodeURIComponent(created.key)}`,
		status: { id: "", name: "", category: "new" },
		priority: null,
		assignee: null,
		labels: [],
	}));
}

/** `APP-1` is not in "APP-12" or "WEB-APP-1". */
function mentions(content: string, text: string): boolean {
	const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`(?<![\\w-])${escaped}(?!\\w)`, "i").test(content);
}

/** Jira's text search is fuzzy, so every result is read and checked. */
export async function forkFindTicket(
	jira: ForkJiraProvider,
	connectionId: string,
	projectKey: string,
	text: string,
): Promise<ForkTask | null> {
	const phrase = text.replace(/["\\]/g, " ").trim();
	if (!phrase) return null;
	const { items } = await jira.list(
		connectionId,
		`project = "${projectKey.replace(/["\\]/g, "")}" AND text ~ "\\"${phrase}\\"" ORDER BY created DESC`,
	);
	let closed: ForkTask | null = null;
	for (const { key } of items.slice(0, 10)) {
		const ticket = await jira.get(connectionId, key);
		if (!mentions(`${ticket.title}\n${ticket.description}`, text.trim()))
			continue;
		if (ticket.status.category !== "done") return ticket;
		closed ??= ticket;
	}
	return closed;
}
