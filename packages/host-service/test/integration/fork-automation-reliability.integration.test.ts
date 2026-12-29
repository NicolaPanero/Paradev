import { afterEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import {
	forkAutomationAttempts,
	forkJiraAutomations,
} from "../../src/db/fork-schema";
import { workspaces } from "../../src/db/schema";
import { forkSaveAutomationOptions } from "../../src/fork-integrations/fork-automation-engine";
import { ForkConnectionStore } from "../../src/fork-integrations/fork-store";
import { forkProviderFixture } from "../helpers/fork-provider-fixture";
import { createBasicScenario } from "../helpers/scenarios";

const scope = "00000000-0000-0000-0000-000000000001";
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
	for (const dispose of cleanups.splice(0).reverse()) await dispose();
});

async function setup() {
	const { transport } = forkProviderFixture();
	const scenario = await createBasicScenario({
		hostOptions: {
			forkTransport: ((url, init) =>
				transport(
					String(url).replace("/issue/10007", "/issue/APP-7"),
					init,
				)) as typeof transport,
		},
	});
	cleanups.push(scenario.dispose);
	const { host, projectId } = scenario;
	const store = new ForkConnectionStore(host.db, scope);
	const jira = store.create("jira", "token", "https://one.atlassian.net");
	store.save(jira, { token: "jira-one", email: "one@example.test" });
	const api = host.trpc.forkTasks;
	const { id } = await api.automationCreate.mutate({
		connectionId: jira.id,
		projectId,
		name: "Triage",
		jql: "project = APP",
		agent: "codex",
		prompt: "Diagnose",
	});
	const rule = () =>
		host.db
			.select()
			.from(forkJiraAutomations)
			.where(eq(forkJiraAutomations.id, id))
			.get();
	const attempt = () => {
		const attemptId = crypto.randomUUID();
		host.db
			.insert(forkAutomationAttempts)
			.values({
				id: attemptId,
				ruleId: id,
				eventKey: attemptId,
				title: "Old",
				prompt: "x",
				state: "queued",
				createdAt: 1,
				updatedAt: 1,
			})
			.run();
		return () =>
			host.db
				.select()
				.from(forkAutomationAttempts)
				.where(eq(forkAutomationAttempts.id, attemptId))
				.get()?.state;
	};
	return { ...scenario, api, id, jira, rule, attempt };
}

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean) {
	for (let i = 0; i < 200; i++) {
		const value = await read();
		if (done(value)) return value;
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	throw new Error("condition not reached");
}

test("a second run on the same issue uses the workspace that has its branch", async () => {
	const { api, id, host, jira } = await setup();
	const finish = async (count: number) => {
		const { length } = await until(
			() => api.automationAttempts.query({ id }),
			(rows) =>
				rows.length === count &&
				rows.every((row) => !["queued", "launching"].includes(row.state)),
		);
		host.db
			.update(forkAutomationAttempts)
			.set({ state: "agent_done", nextAttemptAt: null })
			.run();
		return length;
	};
	const run = { id, taskKey: "APP-7", dryRun: false };
	await api.automationRunNow.mutate(run);
	await finish(1);
	await api.automationRunNow.mutate(run);
	await finish(2);
	const attempts = await api.automationAttempts.query({ id });
	expect(new Set(attempts.map((row) => row.workspaceId)).size).toBe(1);
	expect(attempts.map((row) => row.error)).not.toContain("Workspace not found");
	expect(
		await api.workspaces.query({ connectionId: jira.id, taskId: "10007" }),
	).toHaveLength(1);
});

test("turning a rule on again starts from now unless the user asks for the backlog", async () => {
	const { api, id, host, rule, attempt } = await setup();
	const known = () =>
		host.db.update(forkJiraAutomations).set({ initialized: true }).run();
	const enable = (backlog?: "skip" | "run") =>
		api.automationEnable.mutate({ id, enabled: true, backlog });
	const off = () => api.automationEnable.mutate({ id, enabled: false });
	const runs = async () =>
		(await api.automationAttempts.query({ id })).filter(
			(row) => row.title !== "Old",
		);
	const checked = () =>
		until(
			async () => rule(),
			(row) => !!row?.initialized && !!row.checkedAt,
		);

	known();
	const old = attempt();
	await enable("skip");
	await checked();
	expect(old()).toBe("cancelled");
	expect(await runs()).toEqual([]);

	await off();
	host.db.run("DELETE FROM fork_automation_seen");
	host.db.run("DELETE FROM fork_jira_automation_runs");
	host.db.update(forkJiraAutomations).set({ checkedAt: null }).run();
	await enable("run");
	await until(runs, (rows) => rows.length === 1);
});

test("a rule the app paused keeps its backlog when it is turned on", async () => {
	const { api, id, host, rule } = await setup();
	host.db
		.update(forkJiraAutomations)
		.set({ initialized: true, enabled: true })
		.run();
	forkSaveAutomationOptions({ db: host.db, organizationId: scope }, id, {
		pausedReason: "Paused after 3 failed launches in a row.",
	});
	await api.automationEnable.mutate({ id, enabled: true });
	expect(rule()?.initialized).toBe(true);
	await until(
		() => api.automationAttempts.query({ id }),
		(rows) => rows.length === 1,
	);
});

test("archived workspaces are not listed for an issue", async () => {
	const { api, host, jira, workspaceId } = await setup();
	await api.startWork.mutate({
		workspaceId,
		connectionId: jira.id,
		key: "APP-7",
		taskId: "10007",
		title: "Issue",
		url: "https://one.atlassian.net/browse/APP-7",
	});
	const target = { connectionId: jira.id, taskId: "10007" };
	expect(await api.workspaces.query(target)).toHaveLength(1);
	host.db
		.update(workspaces)
		.set({ archivedAt: 1 })
		.where(eq(workspaces.id, workspaceId))
		.run();
	expect(await api.workspaces.query(target)).toEqual([]);
});
