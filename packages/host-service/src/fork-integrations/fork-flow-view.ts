import type {
	ForkFlowReport,
	ForkFlowReportKind,
	ForkFlowRunView,
} from "@superset/shared/fork-integrations";
import type { HostServiceContext } from "../types";
import {
	forkAutomationRules,
	forkQueueReasons,
} from "./fork-automation-engine";
import type { ForkAutomationRule } from "./fork-automation-sources";
import { forkFlowActions } from "./fork-flow-actions";
import {
	FORK_FLOW_CLOSED,
	type ForkFlowRun,
	forkFlowAttempt,
	forkFlowConfig,
	forkListFlowRuns,
} from "./fork-flow-runs";
import { forkFlowHeld } from "./fork-flow-steps";

type Ctx = Pick<HostServiceContext, "db" | "organizationId">;

const EXCERPT = 600;

function short(report: ForkFlowReport): ForkFlowReport {
	return {
		...report,
		message: report.summary ? "" : report.message.slice(0, EXCERPT),
	};
}

export function forkFlowText(
	report: ForkFlowReport | undefined,
): string | null {
	const text = report?.message.trim();
	return text ? text : null;
}

function view(
	ctx: Ctx,
	run: ForkFlowRun,
	rule: ForkAutomationRule,
	reasons: ReturnType<typeof forkQueueReasons>,
): ForkFlowRunView | null {
	const config = forkFlowConfig(rule, run);
	if (!config) return null;
	const { data } = run;
	const attempt = forkFlowAttempt(ctx, run);
	const reports = Object.entries(data.reports) as [
		ForkFlowReportKind,
		ForkFlowReport | undefined,
	][];
	const closed = FORK_FLOW_CLOSED.some((state) => state === run.state);
	return {
		id: run.id,
		ruleId: run.ruleId,
		ruleName: rule.name,
		sourceKind: rule.options.sourceKind,
		title: run.title,
		url: run.url,
		state: run.state,
		step: run.step,
		phase: run.step === "verify" ? (data.phase ?? "check") : null,
		reason: run.reason,
		detail: run.detail,
		steps: config.steps,
		ticketTarget: config.ticket,
		ticket: data.ticket ?? null,
		draft: run.step === "ticket" ? (data.draft ?? null) : null,
		sentry: data.sentry ?? null,
		reports: Object.fromEntries(
			reports.flatMap(([kind, report]) =>
				report ? [[kind, short(report)]] : [],
			),
		),
		texts: reports.flatMap(([kind, report]) =>
			forkFlowText(report) ? [kind] : [],
		),
		actions: forkFlowActions(run),
		checks: data.checks
			? { ...data.checks, output: closed ? "" : data.checks.output }
			: null,
		changes: data.changes ?? null,
		pullRequest: data.pullRequest
			? {
					connectionId: data.pullRequest.connectionId,
					repository: data.pullRequest.repository,
					number: data.pullRequest.number,
					url: data.pullRequest.url,
					state: data.pullRequest.state,
					headCommit: data.pullRequest.headCommit,
					isDraft: data.pullRequest.isDraft,
					mergeMethods: data.pullRequest.mergeMethods,
					defaultMergeMethod: data.pullRequest.defaultMergeMethod,
				}
			: null,
		workspaceId: run.workspaceId,
		terminalId:
			attempt?.terminalId ??
			(data.chats.implement ?? data.chats.analyze)?.terminalId ??
			null,
		agentState: run.state === "working" ? (attempt?.state ?? null) : null,
		queueReason: attempt
			? (reasons.get(attempt.id)?.queueReason ?? null)
			: run.state === "working" &&
					(run.step === "ticket" || run.step === "pull_request") &&
					forkFlowHeld({ run, rule }, run.step)
				? "paused"
				: null,
		createdAt: run.createdAt,
		updatedAt: run.updatedAt,
	};
}

export function forkFlowViews(ctx: Ctx): ForkFlowRunView[] {
	const rules = new Map(
		forkAutomationRules(ctx).map((rule) => [rule.id, rule]),
	);
	const reasons = forkQueueReasons(ctx);
	return forkListFlowRuns(ctx, [...rules.keys()]).flatMap((run) => {
		const rule = rules.get(run.ruleId);
		return (rule && view(ctx, run, rule, reasons)) || [];
	});
}
