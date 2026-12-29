import { expect, test } from "bun:test";
import {
	forkFlowFixture,
	sentryEvent,
} from "../../test/helpers/fork-flow-fixture";
import {
	forkAutomationAttempts,
	forkFlowRuns,
	forkJiraAutomations,
} from "../db/fork-schema";
import { forkScanAutomations } from "./fork-automation-engine";
import type { ForkAutomationEvent } from "./fork-automation-sources";

function scan(
	ctx: ReturnType<typeof forkFlowFixture>["ctx"],
	sources: { sentry?: ForkAutomationEvent[]; jira?: ForkAutomationEvent[] },
) {
	return forkScanAutomations(ctx, {
		now: () => 1_000_000,
		sources: {
			sentry: async () => sources.sentry ?? [],
			jira: async () => sources.jira ?? [],
		},
		launch: () => Promise.reject(new Error("a scan starts no agent")),
	});
}

test("an event of a flow starts one run of it, and no agent run", async () => {
	const { ctx, db } = forkFlowFixture();
	await scan(ctx, { sentry: [sentryEvent("1")] });
	await scan(ctx, { sentry: [sentryEvent("1")] });
	expect(db.select().from(forkFlowRuns).all()).toHaveLength(1);
	expect(db.select().from(forkAutomationAttempts).all()).toEqual([]);
});

test("a Jira automation leaves the ticket of an open flow alone", async () => {
	const { ctx, db } = forkFlowFixture();
	await scan(ctx, { sentry: [sentryEvent("1")] });
	db.update(forkFlowRuns).set({ ticketId: "501" }).run();
	db.insert(forkJiraAutomations)
		.values({
			id: "triage",
			scope: "org",
			connectionId: "jira",
			projectId: "p",
			name: "Triage",
			jql: "labels = ready",
			agent: "codex",
			prompt: "Analyse",
			enabled: true,
			initialized: true,
		})
		.run();
	const ticket = (id: string): ForkAutomationEvent => ({
		...sentryEvent(id),
		sentry: undefined,
		jira: {
			id,
			key: `APP-${id}`,
			title: "A ticket",
			url: `https://jira.example/browse/APP-${id}`,
		} as ForkAutomationEvent["jira"],
	});
	await scan(ctx, { jira: [ticket("501"), ticket("502")] });
	expect(
		db
			.select()
			.from(forkAutomationAttempts)
			.all()
			.map(({ eventKey }) => eventKey),
	).toEqual(["502"]);
});
