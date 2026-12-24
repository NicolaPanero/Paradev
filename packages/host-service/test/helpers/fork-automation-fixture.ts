import { Database } from "bun:sqlite";
import { resolve } from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import type { HostDb } from "../../src/db";
import {
	forkAutomationAttempts,
	forkJiraAutomations,
} from "../../src/db/fork-schema";
import { ensureForkTables } from "../../src/db/fork-tables";
import * as schema from "../../src/db/schema";
import type { ForkAgentWatch } from "../../src/fork-integrations/fork-automation-reconcile";
import type { HostServiceContext } from "../../src/types";

/** A migrated in-memory host with one project, one workspace and one rule. */
export function forkAutomationFixture(
	overrides: Partial<Record<keyof HostServiceContext, unknown>> = {},
) {
	const sqlite = new Database(":memory:");
	const raw = drizzle(sqlite, { schema });
	migrate(raw, {
		migrationsFolder: resolve(import.meta.dir, "../../drizzle"),
	});
	ensureForkTables(sqlite);
	const db = raw as unknown as HostDb;
	db.insert(schema.projects).values({ id: "p", repoPath: "/repo" }).run();
	const workspace = (id: string, values = {}) =>
		db
			.insert(schema.workspaces)
			.values({
				id,
				projectId: "p",
				branch: `branch-${id}`,
				name: id,
				worktreePath: `/worktrees/${id}`,
				...values,
			})
			.run();
	workspace("w");
	db.insert(forkJiraAutomations)
		.values({
			id: "rule",
			scope: "org",
			connectionId: "jira",
			projectId: "p",
			name: "Work",
			jql: "labels = ready",
			agent: "codex",
			prompt: "Fix it",
			enabled: true,
			initialized: true,
		})
		.run();
	const attempt = (id: string, values = {}) =>
		db
			.insert(forkAutomationAttempts)
			.values({
				id,
				ruleId: "rule",
				eventKey: id,
				title: id,
				prompt: "x",
				workspaceId: "w",
				terminalId: `t-${id}`,
				state: "running",
				createdAt: 1,
				updatedAt: 1,
				...values,
			})
			.run();
	const run = (id: string) =>
		db
			.select()
			.from(forkAutomationAttempts)
			.where(eq(forkAutomationAttempts.id, id))
			.get();
	const ctx = {
		db,
		organizationId: "org",
		credentials: {},
		...overrides,
	} as unknown as HostServiceContext;
	return { sqlite, db, ctx, attempt, run, workspace };
}

export function forkAgentWatchFixture(
	values: Partial<ForkAgentWatch> = {},
): ForkAgentWatch {
	return {
		startedAt: 0,
		missing: new Map(),
		agent: () => undefined,
		ended: () => false,
		successor: () => undefined,
		archived: () => false,
		terminals: async () => new Set(),
		...values,
	};
}
