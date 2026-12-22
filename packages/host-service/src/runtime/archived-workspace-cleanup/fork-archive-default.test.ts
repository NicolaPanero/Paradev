import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { FORK_ARCHIVE_NEVER_HOURS } from "@superset/shared/fork-archive-retention";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import type { HostDb } from "../../db";
import { ensureForkTables } from "../../db/fork-tables";
import * as schema from "../../db/schema";
import { archivedWorkspaceRetentionRouter } from "../../trpc/router/settings/archived-workspace-retention";
import { assertForkWorktreeUnshared } from "../../trpc/router/workspace-cleanup/fork-worktree-ownership";
import type { HostServiceContext } from "../../types";
import {
	readStoredRetention,
	runArchivedWorkspaceCleanup,
} from "./archived-workspace-cleanup";
import { seedForkArchiveRetention } from "./fork-archive-default";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2027, 0, 1);

function setup() {
	const sqlite = new Database(":memory:");
	const drizzled = drizzle(sqlite, { schema });
	migrate(drizzled, {
		migrationsFolder: resolve(import.meta.dir, "../../../drizzle"),
	});
	ensureForkTables(sqlite);
	const db = drizzled as unknown as HostDb;
	const ctx = { db, isAuthenticated: true } as unknown as HostServiceContext;
	const archive = (id: string, archivedAt: number) =>
		db
			.insert(schema.workspaces)
			.values({
				id,
				projectId: null,
				worktreePath: `/wt/${id}`,
				branch: id,
				name: id,
				type: "session",
				archivedAt,
				archiveReason: "user",
			})
			.run();
	const cleanUp = async () => {
		const deleted: string[] = [];
		await runArchivedWorkspaceCleanup(ctx, {
			now: NOW,
			prepare: async () => true,
			destroy: async (_ctx, input) => {
				deleted.push(input.workspaceId);
				return undefined as never;
			},
		});
		return deleted.sort();
	};
	return {
		db,
		ctx,
		archive,
		cleanUp,
		settings: archivedWorkspaceRetentionRouter.createCaller(ctx),
	};
}

test("a host with no choice never deletes an archive, also one made before the upgrade", async () => {
	const { db, archive, cleanUp, settings } = setup();
	archive("before-upgrade", NOW - 2_000 * DAY_MS);
	archive("with-upstream-default", NOW - 40 * DAY_MS);
	db.insert(schema.workspaceArchiveDefaults)
		.values({
			workspaceId: "with-upstream-default",
			archivedAt: NOW - 40 * DAY_MS,
			retentionHours: 24,
		})
		.run();

	seedForkArchiveRetention(db);

	expect(await cleanUp()).toEqual([]);
	expect(await settings.get()).toEqual({
		days: 7,
		hours: FORK_ARCHIVE_NEVER_HOURS,
		overrides: [],
	});
});

test.each([
	{ hours: 0, stored: 0 },
	{ hours: 1, stored: -1 },
	{ hours: 72, stored: 3 },
] as const)("a saved choice of $hours hours survives the next start", async ({
	hours,
	stored,
}) => {
	const { db, archive, cleanUp, settings } = setup();
	archive("old", NOW - 4 * DAY_MS);
	seedForkArchiveRetention(db);
	await settings.set({ hours });

	seedForkArchiveRetention(db);

	expect(readStoredRetention(db)).toBe(stored);
	expect(await cleanUp()).toEqual(["old"]);
});

test("Never can be chosen again after a shorter time", async () => {
	const { archive, cleanUp, settings } = setup();
	archive("old", NOW - 400 * DAY_MS);
	await settings.set({ hours: 24 });
	expect((await settings.set({ hours: FORK_ARCHIVE_NEVER_HOURS })).hours).toBe(
		FORK_ARCHIVE_NEVER_HOURS,
	);
	expect(await cleanUp()).toEqual([]);
});

test("an archived workspace still owns its folder; a deleted one does not", () => {
	const { db, ctx, archive } = setup();
	archive("kept", NOW);
	const check = () =>
		assertForkWorktreeUnshared(ctx, "other", "/wt/kept", "/no-home");
	expect(check).toThrow("still used");
	db.update(schema.workspaces).set({ archiveReason: "deleted" }).run();
	expect(check).not.toThrow();
});
