import { expect, test } from "bun:test";
import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

/** `gh` answers from `replies` (first path fragment that matches) through the real jq filter. */
function runScript(
	script: string,
	replies: Record<string, unknown>,
	env: Record<string, string> = {},
	afterWait: Record<string, unknown> = {},
) {
	const directory = mkdtempSync(join(tmpdir(), "fork-watch-"));
	try {
		const cases = Object.entries(replies).map(([path, reply], index) => {
			writeFileSync(join(directory, `${index}.json`), JSON.stringify(reply));
			if (path in afterWait)
				writeFileSync(
					join(directory, `${index}.json.later`),
					JSON.stringify(afterWait[path]),
				);
			return `*${path}*) file=${index}.json ;;`;
		});
		writeFileSync(
			join(directory, "gh"),
			`#!/bin/bash
case "$*" in *"--method "*) printf '%s\\n' "$*" >> "${directory}/writes"; exit 0 ;; esac
filter=.
for argument; do [ "\${previous:-}" = --jq ] && filter="$argument"; previous="$argument"; done
case "$*" in
${cases.join("\n")}
*) echo "Unexpected call: $*" >&2; exit 99 ;;
esac
exec jq -r "$filter" "${directory}/$file"
`,
			{ mode: 0o700 },
		);
		writeFileSync(
			join(directory, "sleep"),
			`#!/bin/bash
echo "sleep $*" >> "${directory}/writes"
for later in "${directory}"/*.later; do [ ! -e "$later" ] || mv "$later" "\${later%.later}"; done
`,
			{ mode: 0o700 },
		);
		writeFileSync(join(directory, "writes"), "");
		const result = Bun.spawnSync(["bash", join(root, "scripts/fork", script)], {
			env: {
				...process.env,
				PATH: `${directory}:${process.env.PATH}`,
				GITHUB_REPOSITORY: "test/fork",
				...env,
			},
		});
		return {
			code: result.exitCode,
			stderr: result.stderr.toString(),
			writes: readFileSync(join(directory, "writes"), "utf8"),
		};
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

const build = (runner: number, steps: unknown[]) => ({
	id: 42,
	conclusion: runner ? "failure" : "cancelled",
	runner_id: runner,
	steps,
});
const release = (job: unknown, attempt = 1, head = "abc") => ({
	"actions/runs/7/jobs": { jobs: [job] },
	"actions/runs/7": {
		status: "completed",
		conclusion: "failure",
		run_attempt: attempt,
		head_sha: "abc",
	},
	"commits/fork/main": { sha: head },
	"releases?": [{ target_commitish: "older", draft: false }],
	"commits/abc/pulls": [{ number: 12 }],
	"issues/12/comments": [],
});
const watchRelease = (
	replies: Record<string, unknown>,
	afterWait?: Record<string, unknown>,
) => runScript("fork-watch-release.sh", replies, { RUN_ID: "7" }, afterWait);
const rerun = "api --method POST repos/test/fork/actions/jobs/42/rerun\n";

test("a release job without a runner starts again after a wait, up to the last attempt", () => {
	expect(watchRelease(release(build(0, []))).writes).toBe(
		`sleep 45m\n${rerun}`,
	);
	const third = watchRelease(release(build(0, []), 3)).writes;
	expect(third).toStartWith(`sleep 45m\n${rerun}`);
	expect(third).toContain("issues/12/comments");
	expect(third).toContain("tries again every hour");
	const last = watchRelease(release(build(0, []), 48)).writes;
	expect(last).not.toContain("rerun");
	expect(last).not.toContain("sleep");
	expect(last).toContain("issues/12/comments");
});

test("the daily check starts a release without a runner at once", () => {
	const daily = runScript(
		"fork-watch-release.sh",
		{
			"fork-release.yml/runs": { workflow_runs: [{ id: 7 }] },
			...release(build(0, []), 5),
		},
		{ RUN_ID: "" },
	);
	expect(daily.writes).toBe(rerun);
});

test("a release that changed during the wait is left alone", () => {
	const waiting = release(build(0, []));
	const run = waiting["actions/runs/7"];
	for (const change of [
		{ "actions/runs/7": { ...run, status: "in_progress", conclusion: null } },
		{ "actions/runs/7": { ...run, run_attempt: 2 } },
		{ "commits/fork/main": { sha: "newer" } },
		{ "releases?": [{ target_commitish: "abc", draft: false }] },
	]) {
		const result = watchRelease(waiting, change);
		expect([result.code, result.writes]).toEqual([0, "sleep 45m\n"]);
	}
});

test("a real failure is reported once and never retried", () => {
	const failed = build(5, [{ name: "Package macOS" }]);
	const first = watchRelease(release(failed));
	expect(first.writes).toContain("actions/runs/7");
	expect(first.writes).not.toContain("rerun");
	const again = watchRelease({
		...release(failed),
		"issues/12/comments": [{ body: "<!-- fork-release-watch 7 1 -->\nfailed" }],
	});
	expect([again.code, again.writes]).toEqual([0, ""]);
});

test("a failed release of an older commit is left alone", () => {
	const result = watchRelease(release(build(0, []), 1, "newer"));
	expect([result.code, result.writes]).toEqual([0, ""]);
});

test("the sync starts only when its schedule stopped and the owner did not switch it off", () => {
	const day = 24 * 60 * 60;
	const sync = (state: string, ageDays: number) =>
		runScript(
			"fork-watch-sync.sh",
			{
				"fork-sync-upstream.yml/runs": {
					workflow_runs: [{ created_at: "2026-12-10T00:00:00Z" }],
				},
				"fork-sync-upstream.yml": { state },
			},
			{ NOW: String(Date.UTC(2026, 11, 10) / 1000 + ageDays * day) },
		).writes;
	expect(sync("active", 1)).toBe("");
	expect(sync("disabled_manually", 12)).toBe("");
	expect(sync("active", 12)).toContain("dispatches");
	expect(sync("active", 12)).not.toContain("enable");
	expect(sync("disabled_inactivity", 12)).toContain("enable");
});

test("the sync keeps every fork workflow enabled", () => {
	const sync = readFileSync(
		join(root, ".github/workflows/fork-sync-upstream.yml"),
		"utf8",
	);
	const own = readdirSync(join(root, ".github/workflows")).filter((name) =>
		name.startsWith("fork-"),
	);
	expect(own.length).toBeGreaterThan(3);
	for (const name of own)
		expect(sync).toContain(`. != ".github/workflows/${name}"`);
});
