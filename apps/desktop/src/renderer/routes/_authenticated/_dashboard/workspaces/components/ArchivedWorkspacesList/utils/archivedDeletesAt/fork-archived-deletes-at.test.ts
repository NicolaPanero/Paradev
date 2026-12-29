import { expect, test } from "bun:test";
import { FORK_ARCHIVE_NEVER_HOURS } from "@superset/shared/fork-archive-retention";
import { countExpiredArchives } from "../countExpiredArchives";
import { archivedDeletesAt } from "./archivedDeletesAt";

const archived = {
	id: "ws-1",
	archivedAt: 1_000,
	archiveReason: "user",
} as const;
const local = { ...archived, hostType: "local-device" } as const;

test("an archive kept forever has no delete time", () => {
	expect(
		archivedDeletesAt(local, { hours: FORK_ARCHIVE_NEVER_HOURS }),
	).toBeNull();
	expect(
		archivedDeletesAt(local, {
			hours: 24,
			overrides: [
				{ id: "ws-1", archivedAt: 1_000, hours: FORK_ARCHIVE_NEVER_HOURS },
			],
		}),
	).toBeNull();
});

test("choosing Never puts no archive past its delete time", () => {
	expect(
		countExpiredArchives([archived], {
			hours: FORK_ARCHIVE_NEVER_HOURS,
			now: Number.MAX_SAFE_INTEGER,
		}),
	).toBe(0);
});
