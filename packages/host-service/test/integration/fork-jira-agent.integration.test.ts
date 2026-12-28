import { afterEach, expect, test } from "bun:test";
import { TRPCError } from "@trpc/server";
import type { forkFetch } from "../../src/fork-integrations/fork-http";
import { ForkConnectionStore } from "../../src/fork-integrations/fork-store";
import { createBasicScenario } from "../helpers/scenarios";

const scope = "00000000-0000-0000-0000-000000000001";
const module = {
	fieldId: "customfield_1",
	name: "Module",
	required: true,
	schema: { type: "array", items: "option" },
	allowedValues: [{ id: "10", value: "Cart" }],
};

function fakeJira() {
	const statuses: Record<string, string> = {};
	const description = { type: "doc", content: [] as object[] };
	const sent: { path: string; body: Record<string, unknown> }[] = [];
	const issue = (key: string, summary = `Task ${key}`) => {
		const done = statuses[key] === "Done";
		return {
			id: key.replace(/\D/g, ""),
			key,
			fields: {
				summary,
				description,
				status: {
					id: done ? "3" : "1",
					name: statuses[key] ?? "To Do",
					statusCategory: { key: done ? "done" : "new" },
				},
				labels: [],
				project: { key: "APP" },
				issuetype: { name: "Task", hierarchyLevel: 0 },
				subtasks: [{ key: "APP-3" }, { key: "APP-2" }],
				customfield_1: [{ id: "10", value: "Cart" }],
			},
		};
	};
	const transport = (async (raw: string | URL, init: RequestInit = {}) => {
		const { pathname: path } = new URL(raw);
		const key = path.split("/issue/")[1]?.split("/")[0] ?? "";
		const write = init.method === "POST" || init.method === "PUT";
		const body = init.body ? JSON.parse(String(init.body)) : {};
		if (path.endsWith("/field")) return [];
		if (path.endsWith("/search/jql"))
			return { issues: [issue("APP-2"), issue("APP-3")], isLast: true };
		if (write) sent.push({ path, body });
		if (path.endsWith("/issuetypes"))
			return {
				total: 2,
				issueTypes: [
					{ id: "1", name: "Task", hierarchyLevel: 0 },
					{ id: "5", name: "Sub-task", hierarchyLevel: -1 },
				],
			};
		if (path.includes("/issuetypes/")) return { total: 1, fields: [module] };
		if (path.endsWith("/transitions")) {
			if (write) statuses[key] = "Done";
			return {
				transitions: [
					{
						id: "31",
						name: "Close",
						to: { id: "3", name: "Done", statusCategory: { key: "done" } },
						fields: {
							resolution: {
								name: "Resolution",
								required: true,
								allowedValues: [{ id: "7", name: "Fixed" }],
							},
						},
					},
				],
			};
		}
		if (path.endsWith("/comment")) return {};
		if (path.endsWith("/issue") && write) return { id: "9", key: "APP-9" };
		if (key) return issue(key);
		throw new TRPCError({ code: "NOT_FOUND", message: `unexpected ${path}` });
	}) as unknown as typeof forkFetch;
	return { transport, sent, description };
}

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
	for (const dispose of cleanups.splice(0).reverse()) await dispose();
});

async function setup(allowed = true) {
	const jira = fakeJira();
	const { host, workspaceId, dispose } = await createBasicScenario({
		hostOptions: { forkTransport: jira.transport },
	});
	cleanups.push(dispose);
	const store = new ForkConnectionStore(host.db, scope);
	const { id } = store.save(
		store.create("jira", "token", "https://one.atlassian.net"),
		{ token: "jira-token", email: "me@example.test" },
	);
	const { forkTasks, forkConnections } = host.trpc;
	const allow = (enabled: boolean) =>
		forkConnections.setAgentAccess.mutate({ id, enabled });
	if (allowed) await allow(true);
	return { ...jira, id, workspaceId, forkTasks, forkConnections, allow };
}

test("agents reach Jira only while the user allows it", async () => {
	const { forkTasks, forkConnections, allow, id, sent } = await setup(false);
	const read = () => forkTasks.agentIssue.query({ issue: "APP-1" });
	const write = () =>
		forkTasks.agentComment.mutate({ issue: "APP-1", body: "Hi" });
	await expect(read()).rejects.toThrow("Agents cannot use Jira");
	await expect(write()).rejects.toThrow('turn on "Let agents use Jira"');
	await allow(true);
	expect(await read()).toMatchObject({
		key: "APP-1",
		status: "To Do",
		progress: "to do",
	});
	await allow(false);
	await expect(read()).rejects.toThrow("Agents cannot use Jira");
	await allow(true);
	await forkConnections.disconnect.mutate({ id });
	const { connections } = await forkConnections.list.query();
	expect(connections.find((entry) => entry.id === id)).toMatchObject({
		enabled: false,
		agentAccess: false,
	});
	await expect(read()).rejects.toThrow("Jira is not connected");
	expect(sent).toEqual([]);
});

test("an issue on a site that agents cannot use is not read from another one", async () => {
	const { forkTasks } = await setup();
	await expect(
		forkTasks.agentIssue.query({
			issue: "https://two.atlassian.net/browse/APP-1",
		}),
	).rejects.toThrow("Agents have no Jira account for two.atlassian.net");
	expect(
		await forkTasks.agentIssue.query({
			issue: "https://one.atlassian.net/browse/APP-1",
		}),
	).toMatchObject({ key: "APP-1" });
});

test("the issues linked to a workspace and the subtasks keep the order of Jira", async () => {
	const { forkTasks, workspaceId, id } = await setup();
	await forkTasks.link.mutate({ workspaceId, connectionId: id, key: "APP-1" });
	expect(await forkTasks.agentLinkedIssues.query({ workspaceId })).toEqual([
		{
			key: "APP-1",
			title: "Task APP-1",
			url: "https://one.atlassian.net/browse/APP-1",
		},
	]);
	const subtasks = await forkTasks.agentSubtasks.query({ issue: "APP-1" });
	expect(subtasks.map((entry) => entry.key)).toEqual(["APP-3", "APP-2"]);
	expect(subtasks[0]).not.toHaveProperty("description");
});

test("a move asks for the fields that Jira requires, then says the new status", async () => {
	const { forkTasks, sent } = await setup();
	const move = { issue: "APP-1", to: "done" };
	await expect(forkTasks.agentMove.mutate(move)).rejects.toThrow(
		"This move needs Resolution (Fixed)",
	);
	await expect(
		forkTasks.agentMove.mutate({ ...move, to: "Blocked" }),
	).rejects.toThrow('cannot move to "Blocked". Possible: Done');
	expect(sent).toEqual([]);
	expect(
		await forkTasks.agentMove.mutate({
			...move,
			fields: { Resolution: "fixed" },
		}),
	).toEqual({ key: "APP-1", outcome: "moved", status: "Done" });
	expect(sent.at(-1)?.body).toEqual({
		transition: { id: "31" },
		fields: { resolution: { id: "7" } },
	});
	expect(await forkTasks.agentMove.mutate(move)).toEqual({
		key: "APP-1",
		outcome: "already",
		status: "Done",
	});
	expect(sent).toHaveLength(1);
});

test("a subtask takes the fields that Jira requires from its parent", async () => {
	const { forkTasks, sent } = await setup();
	const created = await forkTasks.agentCreateSubtask.mutate({
		issue: "APP-1",
		title: "Read the cart",
		description: "**First** step",
	});
	expect(created.key).toBe("APP-9");
	expect(sent.at(-1)?.body).toMatchObject({
		fields: {
			parent: { key: "APP-1" },
			project: { key: "APP" },
			issuetype: { id: "5" },
			summary: "Read the cart",
			customfield_1: [{ id: "10" }],
			description: { type: "doc" },
		},
	});
});

test("a new description does not remove the images of the old one", async () => {
	const { forkTasks, sent, description } = await setup();
	const update = { issue: "APP-1", description: "New text" };
	await forkTasks.agentUpdate.mutate(update);
	expect(sent).toHaveLength(1);
	description.content.push({ type: "mediaSingle", content: [] });
	await expect(forkTasks.agentUpdate.mutate(update)).rejects.toThrow(
		"which this edit would remove",
	);
	expect(sent).toHaveLength(1);
});
