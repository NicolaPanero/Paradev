import { Trans } from "@lingui/react/macro";
import type { ForkFlowRunView } from "@superset/shared/fork-integrations";
import { ForkRunSection } from "../../../ForkRunSection";
import type { ForkListedRule } from "../../types";
import { ForkFlowItem } from "../ForkFlowItem";
import { ForkRunHistory } from "../ForkRunHistory";

/** The flows that ended, and every run of the automations without a flow. */
export function ForkFlowHistory({
	runs,
	rules,
	rule,
}: {
	runs: ForkFlowRunView[];
	rules: ForkListedRule[];
	/** The automation to show first. */
	rule?: string;
}) {
	const closed = runs.filter(
		(run) =>
			(run.state === "done" || run.state === "discarded") &&
			(!rule || run.ruleId === rule),
	);
	const single = rules.filter(
		({ options }) => !options?.flow && !options?.botId,
	);
	return (
		<div className="space-y-8">
			{closed.length > 0 && (
				<ForkRunSection
					title={<Trans>Ended flows</Trans>}
					tone="bg-muted-foreground"
					count={closed.length}
				>
					<div className="space-y-4">
						{closed.map((run) => (
							<ForkFlowItem key={run.id} run={run} />
						))}
					</div>
				</ForkRunSection>
			)}
			{single.length > 0 && (
				<section className="space-y-3">
					<h2 className="text-xs font-medium">
						<Trans>Single runs</Trans>
					</h2>
					<ForkRunHistory key={rule} rules={single} initialRule={rule ?? ""} />
				</section>
			)}
			{closed.length === 0 && single.length === 0 && (
				<p className="rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">
					<Trans>No flow ended yet.</Trans>
				</p>
			)}
		</div>
	);
}
