import type {
	ForkConnection,
	ForkFlowTicketTarget,
	ForkTask,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import type { HostServiceContext } from "../types";
import { type AdfNode, forkAdfHasMedia } from "./fork-adf";
import { forkAccountsForAgents } from "./fork-agent-access";
import type { ForkJiraProvider } from "./fork-jira";
import {
	type ForkTicketField,
	forkCreateFields,
	forkCreateMetadata,
	forkCreateTicket,
	forkIsAskedField,
	forkTicketTypes,
} from "./fork-jira-create";
import { forkJiraProjectKey } from "./fork-jira-status-mapping";
import { forkAdvanceTask, forkLinkedTasks } from "./fork-jira-workflow";

const KEY = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
const SUBTASK_PAGES = 4;
const SHOWN_CHOICES = 30;
const PROGRESS: Record<string, string> = {
	new: "to do",
	indeterminate: "in progress",
	done: "done",
};

type Fields = Record<string, string>;
interface IssueType {
	id: string;
	name: string;
	subtask?: boolean;
	hierarchyLevel?: number;
}

function fail(code: "BAD_REQUEST" | "NOT_FOUND", message: string): never {
	throw new TRPCError({ code, message });
}

const same = (a: string | undefined, b: string) =>
	a?.trim().toLowerCase() === b.trim().toLowerCase();

const issuePath = (key: string, query = "") =>
	`/rest/api/3/issue/${encodeURIComponent(key)}${query}`;

function siteHost(site: string): string {
	try {
		return new URL(site.includes("://") ? site : `https://${site}`).host;
	} catch {
		return fail("BAD_REQUEST", `"${site}" is not a Jira site`);
	}
}

/** An issue key, or the address of the issue in a browser. */
export function forkIssueRef(text: string): {
	key: string;
	site: string | null;
} {
	const value = text.trim();
	if (KEY.test(value)) return { key: value.toUpperCase(), site: null };
	if (/^https?:\/\//.test(value) && URL.canParse(value)) {
		const url = new URL(value);
		const key =
			url.searchParams.get("selectedIssue") ??
			url.pathname
				.split("/")
				.reverse()
				.find((part) => KEY.test(part));
		if (key && KEY.test(key)) return { key: key.toUpperCase(), site: url.host };
	}
	return fail("BAD_REQUEST", `"${text}" is not a Jira issue key or link`);
}

/** The account for an agent: only one where the user allows agents. */
export function forkAgentAccount(
	ctx: HostServiceContext,
	wanted: { key?: string; site?: string | null; workspaceId?: string } = {},
): ForkConnection {
	const open = forkAccountsForAgents(ctx, "jira");
	const { key, site, workspaceId } = wanted;
	const host = site ? siteHost(site) : null;
	const usable = host
		? open.filter((account) => account.site && siteHost(account.site) === host)
		: open;
	const linked = workspaceId
		? forkLinkedTasks(ctx, workspaceId).find(
				(link) =>
					!key || forkJiraProjectKey(link.key) === forkJiraProjectKey(key),
			)
		: undefined;
	return (
		usable.find((account) => account.id === linked?.connectionId) ??
		usable.find((account) => account.isDefault) ??
		usable[0] ??
		fail("NOT_FOUND", `Agents have no Jira account for ${host}.`)
	);
}

function view(task: ForkTask) {
	return {
		key: task.key,
		title: task.title,
		type: task.type?.name ?? null,
		status: task.status.name,
		progress: PROGRESS[task.status.category] ?? task.status.category,
		assignee: task.assignee?.name ?? null,
		parent: task.parent ?? null,
		url: task.url,
	};
}

export async function forkAgentIssue(
	jira: ForkJiraProvider,
	id: string,
	key: string,
) {
	const task = await jira.get(id, key);
	return {
		...view(task),
		priority: task.priority,
		labels: task.labels,
		sprint: task.sprint ?? null,
		description: task.description,
	};
}

/** The issues under another one, in the order that Jira shows. */
export async function forkAgentSubtasks(
	jira: ForkJiraProvider,
	id: string,
	key: string,
	full = false,
) {
	const readAll = async () => {
		const tasks: ForkTask[] = [];
		let cursor: string | undefined;
		for (let page = 0; page < SUBTASK_PAGES; page++) {
			const { items, nextCursor } = await jira.list(
				id,
				`parent = "${key}" ORDER BY created ASC`,
				cursor,
				full ? ["description"] : [],
			);
			tasks.push(...items);
			if (!nextCursor) break;
			cursor = nextCursor;
		}
		return tasks;
	};
	const [parent, tasks] = await Promise.all([
		jira.api.request<{ fields: { subtasks?: { key: string }[] } }>(
			id,
			issuePath(key, "?fields=subtasks"),
		),
		readAll(),
	]);
	const order = (parent.fields.subtasks ?? []).map((task) => task.key);
	const place = (task: ForkTask) => {
		const index = order.indexOf(task.key);
		return index < 0 ? order.length : index;
	};
	return tasks
		.sort((a, b) => place(a) - place(b))
		.map((task) => ({
			...view(task),
			...(full ? { description: task.description } : {}),
		}));
}

export async function forkAgentSearch(
	jira: ForkJiraProvider,
	id: string,
	jql: string,
	limit: number,
) {
	const { items, nextCursor } = await jira.list(id, jql);
	return {
		issues: items.slice(0, limit).map(view),
		more: !!nextCursor || items.length > limit,
	};
}

export async function forkAgentComments(
	jira: ForkJiraProvider,
	id: string,
	key: string,
	limit: number,
) {
	return (await jira.comments(id, key))
		.slice(0, limit)
		.map(({ author, createdAt, body }) => ({ author, createdAt, body }));
}

const choiceNames = (field: ForkTicketField) =>
	(field.allowedValues ?? []).flatMap(
		(choice) => choice.name ?? choice.value ?? choice.id ?? [],
	);

function describe(field: ForkTicketField): string {
	const names = choiceNames(field);
	if (!names.length) return field.name;
	const more = names.length > SHOWN_CHOICES ? ", ..." : "";
	return `${field.name} (${names.slice(0, SHOWN_CHOICES).join(", ")}${more})`;
}

/** Jira wants the ID of a choice, and a list where more than one is possible. */
export function forkAgentFieldValue(
	field: ForkTicketField,
	text: string,
): unknown {
	const find = (part: string) =>
		field.allowedValues?.find(
			(choice) =>
				choice.id === part.trim() ||
				same(choice.name, part) ||
				same(choice.value, part),
		);
	const one = (part: string): unknown => {
		const choice = find(part);
		if (choice?.id) return { id: choice.id };
		if (choiceNames(field).length)
			fail(
				"BAD_REQUEST",
				`"${part.trim()}" is not a value of ${describe(field)}`,
			);
		const type =
			field.schema?.type === "array" ? field.schema.items : field.schema?.type;
		if (type === "user") return { accountId: part.trim() };
		if (type === "number") return Number(part);
		return field.schema?.type === "array" ? part.trim() : part;
	};
	if (field.schema?.type !== "array") return one(text);
	const parts = find(text) ? [text] : text.split(",");
	return parts.filter((part) => part.trim()).map(one);
}

function fieldValues(
	given: Fields,
	fields: ForkTicketField[],
): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(given).map(([name, text]) => {
			const field =
				fields.find((entry) => entry.id === name) ??
				fields.find((entry) => same(entry.name, name));
			if (!field)
				fail(
					"BAD_REQUEST",
					`There is no field "${name}" here. Fields: ${fields.map((entry) => entry.name).join(", ") || "none"}`,
				);
			return [field.id, forkAgentFieldValue(field, text)];
		}),
	);
}

export async function forkAgentTransitions(
	jira: ForkJiraProvider,
	id: string,
	key: string,
) {
	return (await jira.transitions(id, key)).map((move) => ({
		id: move.id,
		name: move.name,
		status: move.to?.name ?? null,
		progress: move.to ? (PROGRESS[move.to.category] ?? move.to.category) : null,
		needs: move.fields
			.filter((field) => field.required && !field.hasDefaultValue)
			.map(describe),
	}));
}

/** The move of the app when work starts or a pull request opens. */
export async function forkAgentStep(
	ctx: HostServiceContext,
	account: ForkConnection,
	key: string,
	step: "progress" | "review",
) {
	const link = {
		connectionId: account.id,
		taskId: "",
		key,
		title: "",
		url: "",
	};
	const { outcome, status, detail } = await forkAdvanceTask(ctx, link, step);
	if (outcome === "failed")
		throw new TRPCError({
			code: "BAD_GATEWAY",
			message: detail ?? "Jira did not change the status",
		});
	return { key, outcome, status: status ?? null };
}

export async function forkAgentMove(
	jira: ForkJiraProvider,
	id: string,
	key: string,
	to: string,
	given: Fields = {},
) {
	const [{ status: current }, moves] = await Promise.all([
		jira.get(id, key),
		jira.transitions(id, key),
	]);
	if (same(current.name, to))
		return { key, outcome: "already" as const, status: current.name };
	const byStatus = moves.filter((move) => same(move.to?.name, to));
	const wanted = byStatus.length
		? byStatus
		: moves.filter((move) => move.id === to.trim() || same(move.name, to));
	if (!wanted.length) {
		const names = moves.map((move) => move.to?.name ?? move.name);
		fail(
			"BAD_REQUEST",
			`${key} is ${current.name} and cannot move to "${to}". Possible: ${names.join(", ") || "none"}`,
		);
	}
	const missing = (move: (typeof moves)[number]) =>
		move.fields.filter(
			(field) =>
				field.required &&
				!field.hasDefaultValue &&
				!Object.keys(given).some(
					(name) => name === field.id || same(field.name, name),
				),
		);
	const move = wanted.find((entry) => !missing(entry).length);
	if (!move)
		fail(
			"BAD_REQUEST",
			`This move needs ${wanted.flatMap(missing).map(describe).join("; ")}. Pass each one with --field "Name=Value".`,
		);
	const { status } = await jira.transition(
		id,
		key,
		move.id,
		fieldValues(given, move.fields),
	);
	return { key, outcome: "moved" as const, status: status.name };
}

/** The value of a field in the form that Jira takes when it creates an issue. */
export function forkCopiedValue(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(forkCopiedValue);
	if (!value || typeof value !== "object") return value ?? undefined;
	const { accountId, id, child, type } = value as Record<string, unknown>;
	if (type === "doc") return value;
	if (accountId) return { accountId };
	if (id) return child ? { id, child: forkCopiedValue(child) } : { id };
	return value;
}

const isEmpty = (value: unknown) =>
	value === undefined ||
	value === "" ||
	(Array.isArray(value) && !value.length);

const level = (type: IssueType) =>
	type.hierarchyLevel ?? (type.subtask ? -1 : 0);

/** Fields that Jira requires and the agent does not give come from the parent. */
export async function forkAgentCreateSubtask(
	jira: ForkJiraProvider,
	id: string,
	parentKey: string,
	input: { title: string; description: string; type?: string; fields?: Fields },
) {
	const parent = await jira.api.request<{
		fields: { project: { key: string }; issuetype: IssueType };
	}>(id, issuePath(parentKey, "?fields=project,issuetype"));
	const { project, issuetype } = parent.fields;
	const types = (
		await forkCreateMetadata<IssueType>(
			jira,
			id,
			`${encodeURIComponent(project.key)}/issuetypes`,
			"issueTypes",
		)
	).filter((type) => level(type) === level(issuetype) - 1);
	if (!types.length)
		fail(
			"BAD_REQUEST",
			`${parentKey} is of type ${issuetype.name}, which cannot have subtasks in this project`,
		);
	const { type: wanted } = input;
	const type = wanted
		? types.find((entry) => entry.id === wanted || same(entry.name, wanted))
		: types.length === 1
			? types[0]
			: undefined;
	if (!type)
		fail(
			"BAD_REQUEST",
			`Choose the type of the new issue with --type: ${types.map((entry) => entry.name).join(", ")}`,
		);
	const metadata = (
		await forkCreateFields(jira, id, project.key, type.id)
	).filter((field) => field.fieldId !== "parent");
	const fields = metadata.map(({ fieldId, ...field }) => ({
		...field,
		id: fieldId,
	}));
	const values = fieldValues(input.fields ?? {}, fields);
	const missing = metadata
		.filter((field) => forkIsAskedField(field) && !(field.fieldId in values))
		.map((field) => field.fieldId);
	if (missing.length) {
		const { fields: inherited } = await jira.api.request<{
			fields: Record<string, unknown>;
		}>(id, issuePath(parentKey, `?fields=${missing.join(",")}`));
		for (const name of missing) values[name] = forkCopiedValue(inherited[name]);
	}
	const unknown = fields.filter(
		(field) => field.id in values && isEmpty(values[field.id]),
	);
	if (unknown.length)
		fail(
			"BAD_REQUEST",
			`Jira also needs ${unknown.map(describe).join("; ")}. Pass each one with --field "Name=Value".`,
		);
	return view(
		await forkCreateTicket(
			jira,
			{
				connectionId: id,
				projectKey: project.key,
				issueTypeId: type.id,
				fields: {},
			},
			{
				summary: input.title,
				description: input.description,
				fields: { ...values, parent: { key: parentKey } },
			},
		),
	);
}

/** Where a flow files its tickets, from the names that Jira shows. */
export async function forkTicketTarget(
	jira: ForkJiraProvider,
	connectionId: string,
	projectKey: string,
	input: { type?: string; fields?: Fields },
): Promise<ForkFlowTicketTarget> {
	const types = await forkTicketTypes(jira, connectionId, projectKey);
	const { type: wanted } = input;
	const type = wanted
		? types.find((entry) => entry.id === wanted || same(entry.name, wanted))
		: types.length === 1
			? types[0]
			: undefined;
	if (!type)
		fail(
			"BAD_REQUEST",
			`Choose the type of the tickets with --ticket-type: ${types.map((entry) => entry.name).join(", ") || "none"}`,
		);
	const metadata = await forkCreateFields(
		jira,
		connectionId,
		projectKey,
		type.id,
	);
	const fields = fieldValues(
		input.fields ?? {},
		metadata.map(({ fieldId, ...field }) => ({ ...field, id: fieldId })),
	);
	const missing = metadata.filter(
		(field) => forkIsAskedField(field) && isEmpty(fields[field.fieldId]),
	);
	if (missing.length)
		fail(
			"BAD_REQUEST",
			`Jira also needs ${missing.map((field) => describe({ ...field, id: field.fieldId })).join("; ")}. Pass each one with --ticket-field "Name=Value".`,
		);
	return {
		connectionId,
		projectKey,
		issueTypeId: type.id,
		issueTypeName: type.name,
		fields,
	};
}

export async function forkAgentUpdate(
	jira: ForkJiraProvider,
	id: string,
	key: string,
	changes: { title?: string; description?: string },
) {
	if (changes.title === undefined && changes.description === undefined)
		fail("BAD_REQUEST", "Pass a new title or a new description");
	if (changes.description !== undefined) {
		const { fields } = await jira.api.request<{
			fields: { description?: AdfNode | null };
		}>(id, issuePath(key, "?fields=description"));
		if (forkAdfHasMedia(fields.description))
			fail(
				"BAD_REQUEST",
				"The description has images or attachments, which this edit would remove. Write a comment, or ask the user to edit it in Jira.",
			);
	}
	return view(await jira.edit(id, key, changes));
}
