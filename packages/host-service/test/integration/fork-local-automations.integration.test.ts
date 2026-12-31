import { afterEach, expect, test } from "bun:test";
import {
	FORK_INTEGRATIONS_VERSION,
	FORK_JIRA_KEEP,
} from "@superset/shared/fork-integrations";
import { TRPCError } from "@trpc/server";
import {
	forkAutomationAttempts,
	forkJiraAutomationLaunches,
} from "../../src/db/fork-schema";
import { hostAgentConfigs } from "../../src/db/schema";
import type { forkFetch } from "../../src/fork-integrations/fork-http";
import { ForkConnectionStore } from "../../src/fork-integrations/fork-store";
import { getWorkspaceTags } from "../../src/workspaces/local-workspace-store";
import { createBasicScenario } from "../helpers/scenarios";

const scope = "00000000-0000-0000-0000-000000000001";

function fakeJira() {
	const posts: {
		path: string;
		body: { started?: string; timeSpentSeconds?: number };
	}[] = [];
	const worklogs: {
		id: string;
		started: string;
		timeSpentSeconds: number;
		author: { accountId: string; displayName: string };
		created: string;
	}[] = [];
	const issue = (key: string) => ({
		id: key.replace(/\D/g, ""),
		key,
		fields: {
			summary: `Task ${key}`,
			status: { id: "1", name: "To Do", statusCategory: { key: "new" } },
			labels: [],
			issuetype: { name: "Task" },
		},
	});
	const transport = (async (raw: string | URL, init: RequestInit = {}) => {
		const url = new URL(raw);
		const method = init.method ?? "GET";
		const path = url.pathname;
		const body = init.body ? JSON.parse(String(init.body)) : {};
		if (path.endsWith("/myself")) return { accountId: "me", displayName: "Me" };
		if (path.endsWith("/field")) return [];
		if (path.endsWith("/configuration/timetracking")) return { key: "JIRA" };
		if (path.endsWith("/mypermissions"))
			return { permissions: { WORK_ON_ISSUES: { havePermission: true } } };
		if (path.endsWith("/search/jql"))
			return { issues: [issue("APP-1")], isLast: true };
		if (path.includes("/worklog") && method === "POST") {
			posts.push({ path: path + url.search, body });
			const entry = {
				id: `w${worklogs.length + 1}`,
				started: body.started,
				timeSpentSeconds: body.timeSpentSeconds,
				author: { accountId: "me", displayName: "Me" },
				created: body.started,
			};
			worklogs.push(entry);
			return { id: entry.id };
		}
		if (path.includes("/worklog"))
			return { startAt: 0, total: worklogs.length, worklogs };
		if (path.includes("/project/") && path.endsWith("/statuses"))
			return [
				{
					statuses: [
						{ id: "1", name: "To Do", statusCategory: { key: "new" } },
						{
							id: "7",
							name: "In revisione",
							statusCategory: { key: "indeterminate" },
						},
					],
				},
			];
		if (path.includes("/issue/"))
			return issue(path.split("/issue/")[1]?.split("/")[0] ?? "APP-1");
		throw new TRPCError({
			code: "NOT_FOUND",
			message: `unexpected ${method} ${path}`,
		});
	}) as unknown as typeof forkFetch;
	return { transport, posts };
}

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
	for (const dispose of cleanups.splice(0).reverse()) await dispose();
});

async function setup() {
	const jira = fakeJira();
	const scenario = await createBasicScenario({
		hostOptions: { forkTransport: jira.transport },
	});
	cleanups.push(scenario.dispose);
	const store = new ForkConnectionStore(scenario.host.db, scope);
	const connection = store.create("jira", "token", "https://one.atlassian.net");
	store.save(connection, { token: "jira-token", email: "me@example.test" });
	return { ...scenario, jira, connection };
}

test("the host advertises the integration version the new desktop screens check", async () => {
	const { host } = await setup();
	expect(FORK_INTEGRATIONS_VERSION).toBe(16);
	const list = await host.trpc.forkConnections.list.query();
	expect(list.version).toBe(FORK_INTEGRATIONS_VERSION);
});

test("worklogs: capability, one post per operation id, history and today's time", async () => {
	const { host, jira, connection } = await setup();
	const target = { connectionId: connection.id, key: "APP-1" };
	expect(
		(await host.trpc.forkTasks.worklogCapability.query(target)).canLog,
	).toBe(true);
	const input = {
		...target,
		clientOpId: crypto.randomUUID(),
		date: "2026-10-30",
		time: "09:00",
		timeZone: "Europe/Rome",
		timeSpentSeconds: 900,
	};
	const first = await host.trpc.forkTasks.addWorklog.mutate(input);
	const second = await host.trpc.forkTasks.addWorklog.mutate(input);
	expect(first.reused).toBe(false);
	expect(second.reused).toBe(true);
	expect(jira.posts).toHaveLength(1);
	expect(jira.posts[0]?.path).toContain("adjustEstimate=leave");
	expect(jira.posts[0]?.body.started).toBe("2026-10-30T09:00:00.000+0100");
	const page = await host.trpc.forkTasks.worklogs.query(target);
	expect(page.items).toHaveLength(1);
	expect(page.items[0]?.mine).toBe(true);
	const mine = await host.trpc.forkTasks.myTime.query({
		connectionId: connection.id,
		date: "2026-10-30",
		timeZone: "Europe/Rome",
	});
	expect(mine.seconds).toBe(900);
	await expect(
		host.trpc.forkTasks.addWorklog.mutate({
			...input,
			clientOpId: crypto.randomUUID(),
			timeSpentSeconds: 10,
		}),
	).rejects.toThrow();
	await expect(
		host.trpc.forkTasks.addWorklog.mutate({
			...input,
			clientOpId: crypto.randomUUID(),
			date: "2026-03-29",
			time: "02:30",
		}),
	).rejects.toThrow("does not exist");
});

test("status mapping round-trips through the router", async () => {
	const { host, connection } = await setup();
	const target = { connectionId: connection.id, projectKey: "APP" };
	const statuses = await host.trpc.forkTasks.projectStatuses.query(target);
	expect(statuses.map((s) => s.id)).toEqual(["1", "7"]);
	expect(await host.trpc.forkTasks.statusMapping.query(target)).toBeNull();
	await host.trpc.forkTasks.setStatusMapping.mutate({
		...target,
		progressStatusId: null,
		reviewStatusId: "7",
	});
	expect(
		(await host.trpc.forkTasks.statusMapping.query(target))?.reviewStatusId,
	).toBe("7");
});

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean) {
	for (let i = 0; i < 100; i++) {
		const value = await read();
		if (done(value)) return value;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error("condition not reached");
}

test("automation rules: preview, baseline scan, manual run through the live engine, retry, limits", async () => {
	const { host, connection, projectId } = await setup();
	const created = await host.trpc.forkTasks.automationCreate.mutate({
		connectionId: connection.id,
		projectId,
		name: "Triage",
		jql: "labels = ready",
		agent: "codex",
		prompt: "Analyse it",
		options: {
			sourceKind: "jira",
			refire: "never",
			catchupMinutes: 120,
			verifyCommand: "bun test",
			retryLimit: 3,
			targetLimit: null,
		},
	});
	const query = { connectionId: connection.id };
	const list = await host.trpc.forkTasks.automationList.query(query);
	expect(list).toHaveLength(1);
	expect(list[0]?.enabled).toBe(false);
	expect(list[0]?.options?.verifyCommand).toBe("bun test");
	const before = await host.trpc.forkTasks.automationPreview.query({
		id: created.id,
	});
	expect(before.map((row) => row.status)).toEqual(["baseline"]);

	await host.trpc.forkTasks.automationEnable.mutate({
		id: created.id,
		enabled: true,
	});
	await until(
		() => host.trpc.forkTasks.automationList.query(query),
		(rules) => !!rules[0]?.checkedAt,
	);
	const after = await host.trpc.forkTasks.automationPreview.query({
		id: created.id,
	});
	expect(after.map((row) => row.status)).toEqual(["handled"]);
	expect(
		await host.trpc.forkTasks.automationAttempts.query({ id: created.id }),
	).toEqual([]);

	const dry = await host.trpc.forkTasks.automationRunNow.mutate({
		id: created.id,
		taskKey: "APP-1",
		dryRun: true,
	});
	expect(dry.dryRun).toBe(true);
	if (dry.dryRun) expect(dry.prompt).toContain("Analyse it");
	expect(
		await host.trpc.forkTasks.automationAttempts.query({ id: created.id }),
	).toEqual([]);

	const queued = await host.trpc.forkTasks.automationRunNow.mutate({
		id: created.id,
		taskKey: "APP-1",
		dryRun: false,
	});
	if (queued.dryRun) throw new Error("expected a real run");
	const settled = await until(
		() => host.trpc.forkTasks.automationAttempts.query({ id: created.id }),
		(rows) =>
			rows.length > 0 &&
			!["queued", "launching"].includes(rows[0]?.state ?? ""),
	);
	expect(settled[0]?.ruleName).toBe("Triage");
	expect(
		getWorkspaceTags(host.db, settled[0]?.workspaceId ?? "", null),
	).toEqual(["automation"]);
	expect(settled[0]).not.toHaveProperty("prompt");

	const retry = await host.trpc.forkTasks.automationAttemptAction.mutate({
		attemptId: queued.attemptId,
		action: "retry",
	});
	expect(retry.id).not.toBe(queued.attemptId);
	expect(await host.trpc.forkTasks.automationSettings.query()).toEqual({
		maxRunning: 2,
		maxPerProject: 1,
	});
	await expect(
		host.trpc.forkTasks.automationAttemptAction.mutate({
			attemptId: queued.attemptId,
			action: "retry",
		}),
	).rejects.toThrow("cannot be run again");
	await expect(
		host.trpc.forkTasks.automationAttemptAction.mutate({
			attemptId: retry.id,
			action: "verified",
		}),
	).rejects.toThrow("finished run");
	await expect(
		host.trpc.forkTasks.automationAttemptAction.mutate({
			attemptId: retry.id,
			action: "release",
		}),
	).rejects.toThrow("not in progress");
	await host.trpc.forkTasks.automationSaveSettings.mutate({
		maxRunning: 3,
		maxPerProject: 2,
	});
	expect(
		(await host.trpc.forkTasks.automationSettings.query()).maxRunning,
	).toBe(3);
	await host.trpc.forkTasks.automationDelete.mutate({ id: created.id });
	expect(await host.trpc.forkTasks.automationAttempts.query({})).toEqual([]);
});

test("an edit that leaves out the model and the effort goes back to the defaults", async () => {
	const { host, projectId } = await setup();
	const api = host.trpc.forkTasks;
	const fields = {
		projectId,
		name: "By hand",
		jql: "",
		agent: "opencode",
		prompt: "Do it",
		options: { sourceKind: "manual" as const },
	};
	const { id } = await api.automationCreate.mutate(fields);
	host.db
		.insert(forkJiraAutomationLaunches)
		.values({
			ruleId: id,
			surface: "terminal",
			model: "old",
			effort: "high",
			ultracode: true,
		})
		.run();
	host.db
		.insert(hostAgentConfigs)
		.values({
			id: "opencode",
			presetId: "opencode",
			command: "opencode",
			promptTransport: "argv",
			label: "OpenCode",
			displayOrder: 0,
		})
		.run();
	await api.automationUpdate.mutate({
		...fields,
		id,
		launch: { surface: "terminal" },
	});
	expect((await api.automationList.query({}))[0]?.launch).toMatchObject({
		surface: "terminal",
		model: null,
		effort: null,
		ultracode: null,
	});
});

test("a schedule rule needs days and a time, and a Jira rule needs a query", async () => {
	const { host, connection, projectId } = await setup();
	const base = {
		connectionId: connection.id,
		projectId,
		name: "Digest",
		agent: "codex",
		prompt: "Summarize",
	};
	await expect(
		host.trpc.forkTasks.automationCreate.mutate({ ...base, jql: "" }),
	).rejects.toThrow("JQL");
	await expect(
		host.trpc.forkTasks.automationCreate.mutate({
			...base,
			jql: "",
			options: {
				sourceKind: "schedule",
				refire: "never",
				catchupMinutes: 120,
				verifyCommand: null,
				retryLimit: 3,
				targetLimit: null,
			},
		}),
	).rejects.toThrow("days");
	const ok = await host.trpc.forkTasks.automationCreate.mutate({
		...base,
		jql: "",
		options: {
			sourceKind: "schedule",
			schedule: {
				days: [1, 2, 3, 4, 5],
				time: "09:00",
				timeZone: "Europe/Rome",
			},
			refire: "never",
			catchupMinutes: 120,
			verifyCommand: null,
			retryLimit: 3,
			targetLimit: null,
		},
	});
	expect(ok.id).toBeTruthy();
});

test("a schedule with several times and repeats starts from when it is on or changes", async () => {
	const { host, connection, projectId } = await setup();
	const api = host.trpc.forkTasks;
	const timeZone = "Europe/Rome";
	const morning = { days: [1, 3], times: ["08:30", "12:00"], repeat: null };
	const often = {
		days: [6],
		times: [],
		repeat: {
			every: 2,
			unit: "hours" as const,
			from: "09:00",
			to: "18:00",
		},
	};
	const fields = {
		connectionId: connection.id,
		projectId,
		name: "Digest",
		jql: "",
		agent: "codex",
		prompt: "Summarize",
	};
	const optionsWith = (entries: (typeof morning | typeof often)[]) => ({
		sourceKind: "schedule" as const,
		schedule: { days: [1, 3], time: "08:30", timeZone, entries },
	});
	await expect(
		api.automationCreate.mutate({
			...fields,
			options: optionsWith([
				morning,
				{ ...often, repeat: { ...often.repeat, to: "09:00" } },
			]),
		}),
	).rejects.toThrow("after its start");
	const { id } = await api.automationCreate.mutate({
		...fields,
		options: optionsWith([morning, often]),
	});
	const read = async () => {
		const [saved] = await api.automationList.query({});
		return saved?.options?.sourceConfig as { since: number; entries: unknown };
	};
	const created = await read();
	expect(created.entries).toEqual([morning, often]);
	await Bun.sleep(2);
	const save = (entries: (typeof morning | typeof often)[]) =>
		api.automationUpdate.mutate({
			...fields,
			id,
			prompt: "Summarize the week",
			options: optionsWith(entries),
		});
	await save([often, morning]);
	expect((await read()).since).toBe(created.since);
	await save([morning]);
	const changed = await read();
	expect(changed.since).toBeGreaterThan(created.since);
	await Bun.sleep(2);
	await api.automationEnable.mutate({ id, enabled: true });
	const enabled = await read();
	expect(enabled.since).toBeGreaterThan(changed.since);
	expect(enabled.entries).toEqual([morning]);
});

test("timesheet proposals stay off until enabled and never call Jira while off", async () => {
	const { host, connection } = await setup();
	const settings = await host.trpc.forkTasks.timesheetSettings.query({
		connectionId: connection.id,
	});
	expect(settings.enabled).toBe(false);
	await expect(
		host.trpc.forkTasks.timesheetPropose.mutate({
			connectionId: connection.id,
		}),
	).rejects.toThrow("Timesheet proposals are no longer available");
});

test("agent update checks are on by default, can be turned off, and the router only lists agents when on", async () => {
	const { host } = await setup();
	await host.trpc.forkAgentCli.setEnabled.mutate({ enabled: false });
	expect(await host.trpc.forkAgentCli.status.query()).toEqual({
		enabled: false,
		agents: [],
	});
	await host.trpc.forkAgentCli.setEnabled.mutate({ enabled: true });
	expect((await host.trpc.forkAgentCli.snooze.mutate()).ok).toBe(true);
	// An agent outside the list is refused by validation before anything runs.
	await expect(
		host.trpc.forkAgentCli.update.mutate({ agent: "grok" as "codex" }),
	).rejects.toBeDefined();
});

test("the project workflow preserves legacy choices and separates the five events", async () => {
	const { host, connection } = await setup();
	const api = host.trpc.forkTasks;
	const target = { connectionId: connection.id, projectKey: "APP" };
	expect(await api.workflow.query(target)).toEqual({
		progress: null,
		link: FORK_JIRA_KEEP,
		automation: null,
		review: null,
		merge: FORK_JIRA_KEEP,
	});
	await api.setStatusMapping.mutate({
		...target,
		progressStatusId: "7",
		reviewStatusId: "8",
	});
	expect(await api.workflow.query(target)).toEqual({
		progress: "7",
		link: FORK_JIRA_KEEP,
		automation: "7",
		review: "8",
		merge: FORK_JIRA_KEEP,
	});
	const workflow = {
		progress: "7",
		link: null,
		automation: FORK_JIRA_KEEP,
		review: "8",
		merge: "9",
	};
	await api.setWorkflow.mutate({ ...target, ...workflow });
	expect(await api.workflow.query(target)).toEqual(workflow);
	expect(
		(await api.workflow.query({ ...target, projectKey: "OTHER" })).merge,
	).toBe(FORK_JIRA_KEEP);
	await api.setStatusMapping.mutate({
		...target,
		progressStatusId: null,
		reviewStatusId: null,
	});
	expect((await api.workflow.query(target)).automation).toBe(FORK_JIRA_KEEP);
});

test("triage stays read-only across an old desktop edit, preview and manual dry run", async () => {
	const { host, connection, projectId } = await setup();
	const api = host.trpc.forkTasks;
	const fields = {
		projectId,
		name: "Triage",
		jql: "project = APP",
		agent: "codex",
		prompt: "Diagnose",
	};
	const options = {
		sourceKind: "jira",
		refire: "never",
		catchupMinutes: 120,
		verifyCommand: null,
		retryLimit: 2,
		targetLimit: null,
	} as const;
	const { id } = await api.automationCreate.mutate({
		...fields,
		connectionId: connection.id,
		options: { ...options, jiraStart: "keep" },
	});
	await api.automationUpdate.mutate({ ...fields, id, options });
	expect(
		(await api.automationList.query({ connectionId: connection.id }))[0]
			?.jiraStart,
	).toBe("keep");
	expect((await api.automationPreview.query({ id }))[0]?.jiraStatus).toBe(
		FORK_JIRA_KEEP,
	);
	const dry = await api.automationRunNow.mutate({
		id,
		taskKey: "APP-1",
		dryRun: true,
	});
	expect(dry.dryRun && dry.jiraStatus).toBe(FORK_JIRA_KEEP);
	await api.automationUpdate.mutate({
		...fields,
		id,
		options: {
			...options,
			jiraStart: { projectKey: "APP", statusId: "7", statusName: "Ready" },
		},
	});
	expect((await api.automationPreview.query({ id }))[0]?.jiraStatus).toBe("7");
	const other = await api.automationRunNow.mutate({
		id,
		taskKey: "OTHER-1",
		dryRun: true,
	});
	expect(other.dryRun && other.jiraStatus).toBe(FORK_JIRA_KEEP);
	expect(await api.automationAttempts.query({ id })).toEqual([]);
});

test("the queue filter lists the next run first and respects the selected Jira connection", async () => {
	const { host, connection, projectId } = await setup();
	const api = host.trpc.forkTasks;
	const { id } = await api.automationCreate.mutate({
		connectionId: connection.id,
		projectId,
		name: "Triage",
		jql: "project = APP",
		agent: "codex",
		prompt: "Diagnose",
	});
	for (const [i, state] of (
		["queued", "failed", "queued"] as const
	).entries()) {
		host.db
			.insert(forkAutomationAttempts)
			.values({
				id: crypto.randomUUID(),
				ruleId: id,
				state,
				eventKey: String(i),
				title: String(i),
				prompt: "Diagnose",
				createdAt: i,
				updatedAt: i,
			})
			.run();
	}
	const query = { connectionId: connection.id, id, state: "queued" };
	const queue = await api.automationAttempts.query(query);
	expect(queue.map(({ title, position }) => [title, position])).toEqual([
		["0", 1],
		["2", 2],
	]);
	expect(queue[0]?.queueReason).toBe("paused");
	expect(
		await api.automationAttempts.query({
			...query,
			connectionId: crypto.randomUUID(),
		}),
	).toEqual([]);
});

test("custom tags apply to new workspaces and survive edits from a desktop without tag support", async () => {
	const { host, connection, projectId } = await setup();
	const api = host.trpc.forkTasks;
	const fields = {
		name: "Triage",
		projectId,
		jql: "project = APP",
		agent: "codex",
		prompt: "Diagnose",
	};
	const options = {
		sourceKind: "jira",
		refire: "never",
		catchupMinutes: 120,
		verifyCommand: null,
		retryLimit: 1,
		targetLimit: null,
	} as const;
	const connectionId = connection.id;
	const { id } = await api.automationCreate.mutate({
		...fields,
		connectionId,
		options: {
			...options,
			workspaceTags: [" Automation ", "automation"],
			jiraStart: "keep",
		},
	});
	const read = async () =>
		(await api.automationList.query({ connectionId })).find(
			(rule) => rule.id === id,
		);
	await api.automationUpdate.mutate({ ...fields, id, options });
	expect(await read()).toMatchObject({
		workspaceTags: ["automation"],
		jiraStart: "keep",
	});
	const result = await api.automationRunNow.mutate({
		id,
		taskKey: "APP-1",
		dryRun: false,
	});
	if (result.dryRun) throw new Error("expected a run");
	const [run] = await until(
		() => api.automationAttempts.query({ id }),
		(rows) =>
			rows.length > 0 &&
			!["queued", "launching"].includes(rows[0]?.state ?? ""),
	);
	const workspaceId = run?.workspaceId ?? "";
	expect(getWorkspaceTags(host.db, workspaceId, null)).toEqual(["automation"]);
	const changed = await api.automationUpdate.mutate({
		...fields,
		id,
		options: { ...options, workspaceTags: [] },
	});
	expect(changed.baseline).toBe(false);
	expect((await read())?.workspaceTags).toEqual([]);
	expect(getWorkspaceTags(host.db, workspaceId, null)).toEqual(["automation"]);
	await api.automationUpdate.mutate({
		...fields,
		id,
		options: { ...options, workspaceTags: null },
	});
	expect((await read())?.workspaceTags).toBeNull();
});

test("tag validation and custom folders preserve the schedule", async () => {
	const { host, connection, projectId } = await setup();
	const api = host.trpc.forkTasks;
	const fields = {
		name: "Weekly",
		projectId,
		jql: "",
		agent: "codex",
		prompt: "Summarise",
	};
	const schedule = { days: [1], time: "09:00", timeZone: "Europe/Rome" };
	const options = {
		sourceKind: "schedule",
		refire: "never",
		catchupMinutes: 120,
		verifyCommand: null,
		retryLimit: 1,
		targetLimit: null,
		schedule,
	} as const;
	const connectionId = connection.id;
	const { id } = await api.automationCreate.mutate({
		...fields,
		connectionId,
		options: { ...options, workspaceTags: ["Triage"] },
	});
	await expect(
		api.automationUpdate.mutate({
			...fields,
			id,
			options: { ...options, workspaceTags: ["x".repeat(65)] },
		}),
	).rejects.toMatchObject({ data: { code: "BAD_REQUEST" } });
	const [saved] = await api.automationList.query({ connectionId });
	expect(saved?.workspaceTags).toEqual(["triage"]);
	expect(saved?.options?.sourceConfig).toMatchObject(schedule);
});
