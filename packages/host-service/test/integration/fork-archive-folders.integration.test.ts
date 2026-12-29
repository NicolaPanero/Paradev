import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { hostSettings, workspaces } from "../../src/db/schema";
import { runArchivedWorkspaceCleanup } from "../../src/runtime/archived-workspace-cleanup";
import type { HostServiceContext } from "../../src/types";
import { archiveLocalWorkspace } from "../../src/workspaces/local-workspace-store";
import { createGitFixture } from "../helpers/git-fixture";
import { createBasicScenario } from "../helpers/scenarios";

test("an expired archive saves the uncommitted work of an extra folder and is then deleted", async () => {
	const { host, projectId, dispose } = await createBasicScenario();
	const extra = await createGitFixture();
	try {
		const { id: folderId } = await host.trpc.projectFolders.add.mutate({
			projectId,
			path: extra.repoPath,
		});
		const { workspace } = await host.trpc.workspaces.create.mutate({
			id: randomUUID(),
			projectId,
			branch: "expired-archive",
			skipBranchPrefix: true,
			runSetup: false,
		});
		const folders = await host.trpc.projectFolders.listForWorkspace.query({
			workspaceId: workspace.id,
		});
		const folder = folders.find((f) => f.id === folderId)?.path ?? "";
		writeFileSync(join(folder, "work.txt"), "unsaved");
		host.db
			.insert(hostSettings)
			.values({ id: 1, archivedWorkspaceRetentionDays: 0 })
			.onConflictDoUpdate({
				target: hostSettings.id,
				set: { archivedWorkspaceRetentionDays: 0 },
			})
			.run();
		const ctx = {
			db: host.db,
			eventBus: host.eventBus,
			api: host.api,
			runtime: {},
			credentials: { getCredentials: async () => ({ env: {} }) },
		} as unknown as HostServiceContext;
		const row = archiveLocalWorkspace(ctx, workspace.id, "sidebar");

		expect(
			await runArchivedWorkspaceCleanup(ctx, {
				now: (row?.archivedAt ?? 0) + 61_000,
			}),
		).toBe(1);

		expect(existsSync(folder)).toBe(false);
		expect(
			host.db
				.select({ reason: workspaces.archiveReason })
				.from(workspaces)
				.where(eq(workspaces.id, workspace.id))
				.get()?.reason,
		).toBe("deleted");
		const ref = (
			await extra.git.raw([
				"for-each-ref",
				"--format=%(refname)",
				`refs/paradev/removed-worktrees/${workspace.id}`,
			])
		).trim();
		expect(await extra.git.show([`${ref}:work.txt`])).toBe("unsaved");
	} finally {
		await dispose();
		extra.dispose();
	}
});
