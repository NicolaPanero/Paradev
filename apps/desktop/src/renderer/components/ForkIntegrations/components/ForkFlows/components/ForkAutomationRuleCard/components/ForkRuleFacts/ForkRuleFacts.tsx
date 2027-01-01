import { Trans, useLingui } from "@lingui/react/macro";
import { formatNumber } from "@superset/i18n/format";
import {
	type ForkSentrySearch,
	forkFlowPreset,
	forkScheduleOf,
} from "@superset/shared/fork-integrations";
import { useForkBots } from "../../../../../../hooks/useForkBots";
import { ForkRelativeTime } from "../../../../../ForkRelativeTime";
import {
	FORK_FLOW_PRESET_TEXTS,
	FORK_FLOW_STATE_LABELS,
} from "../../../../constants";
import type { ForkListedRule } from "../../../../types";
import { ForkScheduleSummary } from "../../../ForkScheduleSummary";

const STATES = ["waiting", "stopped", "ready", "working"] as const;

/** What an automation reads, how much it does by itself, and its open runs. */
export function ForkRuleFacts({ rule }: { rule: ForkListedRule }) {
	const { t, i18n } = useLingui();
	const { options, launch, flows } = rule;
	const kind = options?.sourceKind ?? "jira";
	const flow = options?.flow;
	const preset = flow && forkFlowPreset(flow.steps, !!flow.ticket);
	const { data: bots } = useForkBots();
	const bot = options?.botId
		? (bots?.find(({ id }) => id === options.botId)?.name ?? "…")
		: null;
	const sentry = options?.sourceConfig.sentry as ForkSentrySearch | undefined;
	const query =
		kind === "jira" ? rule.jql : kind === "sentry" ? sentry?.query : null;
	const facts = bot
		? [t({ message: `Wakes up ${bot}` })]
		: [
				!flow
					? t({ message: "A single run" })
					: preset
						? i18n._(FORK_FLOW_PRESET_TEXTS[preset].label)
						: t({ message: "Your own steps" }),
				launch?.surface === "terminal" ? t({ message: "Terminal" }) : null,
				launch?.model,
				...(flow
					? STATES.flatMap((state) =>
							flows?.[state]
								? [
										`${i18n._(FORK_FLOW_STATE_LABELS[state])} ${formatNumber(flows[state])}`,
									]
								: [],
						)
					: [
							`${t({ message: "Running" })} ${formatNumber(rule.running)}`,
							`${t({ message: "Queued" })} ${formatNumber(rule.queued)}`,
						]),
			].filter(Boolean);
	return (
		<div className="space-y-1 text-xs text-muted-foreground">
			{kind === "schedule" && options && (
				<ForkScheduleSummary
					schedule={forkScheduleOf(options.sourceConfig)}
					isOn={rule.enabled && !options.pausedReason}
				/>
			)}
			<p>
				{facts.join(" · ")}
				{rule.checkedAt && (
					<>
						{" · "}
						<Trans>checked</Trans>{" "}
						<ForkRelativeTime value={new Date(rule.checkedAt).toISOString()} />
					</>
				)}
			</p>
			{query && (
				<p className="font-mono [overflow-wrap:anywhere]">
					{!!sentry?.projects.length && kind === "sentry" && (
						<span className="text-foreground">
							{sentry.projects.join(", ")}{" "}
						</span>
					)}
					{query}
				</p>
			)}
		</div>
	);
}
