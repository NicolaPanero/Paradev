import { FORK_ARCHIVE_NEVER_HOURS } from "@superset/shared/fork-archive-retention";
import { and, eq, isNull } from "drizzle-orm";
import type { HostDb } from "../../db";
import { hostSettings } from "../../db/schema";
import { getHostWorktreeBaseDir } from "../../trpc/router/settings/worktree-location";
import { retentionHoursToStoredValue } from "./archived-workspace-cleanup";

/** Saves "Never" on a host with no choice yet, before the first cleanup can run. */
export function seedForkArchiveRetention(db: HostDb): void {
	getHostWorktreeBaseDir({ db });
	db.update(hostSettings)
		.set({
			archivedWorkspaceRetentionDays: retentionHoursToStoredValue(
				FORK_ARCHIVE_NEVER_HOURS,
			),
		})
		.where(
			and(
				eq(hostSettings.id, 1),
				isNull(hostSettings.archivedWorkspaceRetentionDays),
			),
		)
		.run();
}
