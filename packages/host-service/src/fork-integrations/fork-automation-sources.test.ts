import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { ForkScheduleEntry } from "@superset/shared/fork-integrations";
import { drizzle } from "drizzle-orm/bun-sqlite";
import type { HostDb } from "../db";
import {
	forkAutomationAttempts,
	forkAutomationSeen,
	forkBotEvents,
	forkBots,
	forkJiraAutomations,
} from "../db/fork-schema";
import { ensureForkTables } from "../db/fork-tables";
import {
	type ForkAutomationDeps,
	forkAutomationRule,
	forkRunAutomationTick,
	forkSaveAutomationOptions,
} from "./fork-automation-engine";
import {
	type ForkAutomationEvent,
	forkScheduleEvents,
} from "./fork-automation-sources";

function fixture() {
	const sqlite = new Database(":memory:");
	sqlite.exec(
		"CREATE TABLE projects (id text PRIMARY KEY); INSERT INTO projects VALUES ('p'); CREATE TABLE workspaces (id text PRIMARY KEY);",
	);
	ensureForkTables(sqlite);
	const db = drizzle(sqlite) as unknown as HostDb;
	db.insert(forkJiraAutomations)
		.values({
			id: "rule",
			scope: "org",
			connectionId: "jira",
			projectId: "p",
			name: "Digest",
			jql: "",
			agent: "codex",
			prompt: "Summarize",
			enabled: true,
		})
		.run();
	return { sqlite, db, organizationId: "org" };
}

const at = (iso: string) => Date.parse(iso);

test("a schedule fires on its days once the time has passed", () => {
	const ctx = fixture();
	try {
		forkSaveAutomationOptions(ctx, "rule", {
			sourceKind: "schedule",
			sourceConfig: {
				days: [1, 2, 3, 4, 5],
				time: "09:00",
				timeZone: "Europe/Rome",
			},
		});
		const rule = forkAutomationRule(ctx, "rule");
		if (!rule) throw new Error("missing rule");
		expect(forkScheduleEvents(rule, at("2026-10-30T07:59:00Z"))).toEqual([]);
		const [event] = forkScheduleEvents(rule, at("2026-10-30T08:00:00Z"));
		expect(event?.key).toBe("schedule:2026-10-30");
		expect(forkScheduleEvents(rule, at("2026-10-31T12:00:00Z"))).toEqual([]);
	} finally {
		ctx.sqlite.close();
	}
});

test("a schedule slot missed while the computer slept beyond the window is skipped", async () => {
	const ctx = fixture();
	try {
		forkSaveAutomationOptions(ctx, "rule", {
			sourceKind: "schedule",
			sourceConfig: { days: [5], time: "09:00", timeZone: "Europe/Rome" },
			catchupMinutes: 60,
		});
		let now = at("2026-10-30T12:00:00Z");
		const launched: string[] = [];
		const deps: ForkAutomationDeps = {
			now: () => now,
			sources: {
				schedule: async (rule) => forkScheduleEvents(rule, now),
			},
			launch: async (_rule, attempt) => {
				launched.push(attempt.eventKey);
				return { workspaceId: "w", terminalId: "t" };
			},
		};
		await forkRunAutomationTick(ctx, deps);
		expect(launched).toEqual([]);
		expect(ctx.db.select().from(forkAutomationAttempts).get()?.state).toBe(
			"skipped",
		);
		now = at("2026-11-06T08:30:00Z");
		await forkRunAutomationTick(ctx, deps);
		expect(launched).toEqual(["schedule:2026-11-06"]);
	} finally {
		ctx.sqlite.close();
	}
});

const every = (
	minutes: number,
	from: string,
	to: string,
): ForkScheduleEntry => ({
	days: [1, 2, 3, 4, 5],
	times: [],
	repeat: { every: minutes, unit: "minutes", from, to },
});

/** A schedule that is on since `since`, and a clock to move by hand. */
function scheduled(
	ctx: ReturnType<typeof fixture>,
	entries: ForkScheduleEntry[],
	{
		since,
		...options
	}: { since: string; catchupMinutes?: number } & {
		botId?: string;
	},
) {
	forkSaveAutomationOptions(ctx, "rule", {
		sourceKind: "schedule",
		sourceConfig: { entries, timeZone: "Europe/Rome", since: at(since) },
		...options,
	});
	let now = 0;
	const launched: string[] = [];
	const deps: ForkAutomationDeps = {
		now: () => now,
		sources: { schedule: async (rule) => forkScheduleEvents(rule, now) },
		launch: async (_rule, attempt) => {
			launched.push(attempt.eventKey.replace("schedule:", ""));
			return { workspaceId: "w", terminalId: "t" };
		},
	};
	return {
		launched,
		tick: (iso: string) => {
			now = at(iso);
			return forkRunAutomationTick(ctx, deps);
		},
		finish: () =>
			ctx.db.update(forkAutomationAttempts).set({ state: "agent_done" }).run(),
	};
}

test("a schedule runs at each of its times, from when it was turned on", async () => {
	const ctx = fixture();
	try {
		const { launched, tick, finish } = scheduled(
			ctx,
			[
				{ days: [5], times: ["09:00", "14:00"], repeat: null },
				every(30, "15:00", "16:00"),
			],
			{ since: "2026-10-30T08:24:00Z" },
		);
		for (let minute = 24; minute < 10 * 60; minute++) {
			await tick(
				new Date(at("2026-10-30T08:00:00Z") + minute * 60_000).toISOString(),
			);
			finish();
		}
		expect(launched).toEqual([
			"2026-10-30T14:00",
			"2026-10-30T15:00",
			"2026-10-30T15:30",
			"2026-10-30T16:00",
		]);
	} finally {
		ctx.sqlite.close();
	}
});

test("runs missed during a sleep become one, also after midnight", async () => {
	const ctx = fixture();
	try {
		const { launched, tick, finish } = scheduled(
			ctx,
			[every(15, "20:00", "23:45")],
			{ since: "2026-10-29T08:00:00Z", catchupMinutes: 60 },
		);
		await tick("2026-10-29T19:00:00Z");
		finish();
		await tick("2026-10-29T23:10:00Z");
		expect(launched).toEqual(["2026-10-29T20:00", "2026-10-29T23:45"]);
	} finally {
		ctx.sqlite.close();
	}
});

test("without a late window a run still starts on time", async () => {
	const ctx = fixture();
	try {
		const { launched, tick } = scheduled(ctx, [every(60, "09:00", "18:00")], {
			since: "2026-10-30T07:00:00Z",
			catchupMinutes: 0,
		});
		await tick("2026-10-30T08:00:50Z");
		await tick("2026-10-30T09:20:00Z");
		expect(launched).toEqual(["2026-10-30T09:00"]);
	} finally {
		ctx.sqlite.close();
	}
});

test("only one scheduled run waits, for an agent and for a bot", async () => {
	const ctx = fixture();
	try {
		const { launched, tick, finish } = scheduled(
			ctx,
			[every(10, "09:00", "18:00")],
			{ since: "2026-10-30T07:00:00Z" },
		);
		for (const time of ["08:00", "08:10", "08:20", "08:30"])
			await tick(`2026-10-30T${time}:00Z`);
		const waiting = ctx.db
			.select()
			.from(forkAutomationAttempts)
			.all()
			.filter((attempt) => attempt.state === "queued");
		expect(waiting.map((attempt) => attempt.eventKey)).toEqual([
			"schedule:2026-10-30T09:10",
		]);
		finish();
		await tick("2026-10-30T08:40:00Z");
		expect(launched).toEqual(["2026-10-30T09:00", "2026-10-30T09:40"]);

		ctx.db
			.insert(forkBots)
			.values({
				id: "ada",
				scope: "org",
				name: "Ada",
				face: "ada",
				role: "Watch",
				agent: { agent: "claude" },
				worker: null,
				projectIds: [],
				maxWakes: 40,
				maxWork: 3,
				createdAt: 1,
				updatedAt: 1,
			})
			.run();
		forkSaveAutomationOptions(ctx, "rule", { botId: "ada" });
		for (const time of ["08:50", "09:00", "09:10"])
			await tick(`2026-10-30T${time}:00Z`);
		expect(
			ctx.db
				.select()
				.from(forkBotEvents)
				.all()
				.map((event) => event.title),
		).toEqual(["Digest · 2026-10-30 09:50"]);
	} finally {
		ctx.sqlite.close();
	}
});

test("old schedule keys go away and other keys stay", async () => {
	const ctx = fixture();
	try {
		const { tick } = scheduled(ctx, [every(60, "09:00", "18:00")], {
			since: "2026-10-01T07:00:00Z",
		});
		const row = { ruleId: "rule", createdAt: at("2026-10-05T08:00:00Z") };
		ctx.db
			.insert(forkAutomationSeen)
			.values([
				{ ...row, itemKey: "schedule:2026-10-05T10:00" },
				{ ...row, itemKey: "10042" },
			])
			.run();
		await tick("2026-10-30T08:00:00Z");
		expect(
			ctx.db
				.select()
				.from(forkAutomationSeen)
				.all()
				.map((seen) => seen.itemKey)
				.sort(),
		).toEqual(["10042", "schedule:2026-10-30T09:00"]);
	} finally {
		ctx.sqlite.close();
	}
});

test("new pull request comments run once together, and the per-target limit stops repeats", async () => {
	const ctx = fixture();
	try {
		forkSaveAutomationOptions(ctx, "rule", {
			sourceKind: "pr_comments",
			targetLimit: 2,
		});
		ctx.db.update(forkJiraAutomations).set({ initialized: true }).run();
		let comments = ["1", "2"];
		const event = (): ForkAutomationEvent => ({
			key: "pr#7:comments",
			target: "pr#7",
			title: "#7 Fix",
			url: null,
			workspaceId: "w7",
			occurredAt: null,
			context: "Pull request #7",
			items: comments.map((id) => ({
				key: `pr#7:comment:${id}`,
				text: `Comment ${id}`,
			})),
		});
		const prompts: string[] = [];
		const deps: ForkAutomationDeps = {
			now: () => 1,
			sources: { pr_comments: async () => [event()] },
			launch: async (_rule, attempt) => {
				prompts.push(attempt.prompt);
				return {
					workspaceId: attempt.workspaceId ?? "",
					terminalId: `t${prompts.length}`,
				};
			},
		};
		const finish = () =>
			ctx.db.update(forkAutomationAttempts).set({ state: "agent_done" }).run();
		await forkRunAutomationTick(ctx, deps);
		await forkRunAutomationTick(ctx, deps);
		expect(prompts).toHaveLength(1);
		expect(prompts[0]).toContain("Comment 1");
		expect(prompts[0]).toContain("Comment 2");
		finish();
		comments = ["1", "2", "3"];
		await forkRunAutomationTick(ctx, deps);
		expect(prompts).toHaveLength(2);
		expect(prompts[1]).toContain("Comment 3");
		expect(prompts[1]).not.toContain("Comment 1");
		finish();
		comments = ["1", "2", "3", "4"];
		await forkRunAutomationTick(ctx, deps);
		expect(prompts).toHaveLength(2);
		const states = ctx.db
			.select()
			.from(forkAutomationAttempts)
			.all()
			.map((a) => a.state);
		expect(states).toContain("skipped");
	} finally {
		ctx.sqlite.close();
	}
});
