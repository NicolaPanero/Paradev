import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Workflow } from "lucide-react";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { useForkFlowRuns } from "../../../../hooks/useForkFlowRuns";
import { ForkRunGroups } from "../../../ForkAutomationRuns/components/ForkRunGroups";
import { FORK_FLOW_STATE_LABELS } from "../../../ForkFlows/constants";
import { forkFlowNeedsUser } from "../../../ForkFlows/utils/forkFlowAlert";
import { ForkRunSection } from "../../../ForkRunSection";
import { ForkTodayPanel } from "../ForkTodayPanel";

/** The flows that need the user, and the open runs of the other automations. */
export function ForkTodayActivity() {
	const { i18n } = useLingui();
	const { data } = useForkConnections();
	const flows = useForkFlowRuns();
	if ((data?.version ?? 0) < 9) return null;
	const waiting = (flows.data ?? []).filter(forkFlowNeedsUser);
	return (
		<ForkTodayPanel
			icon={Workflow}
			title={<Trans>Flows</Trans>}
			actions={
				flows.supported && (
					<Button asChild size="sm" variant="ghost">
						<Link to="/flows">
							<Trans>All flows</Trans>
							<ArrowRight className="size-3.5" aria-hidden />
						</Link>
					</Button>
				)
			}
		>
			<div className="space-y-5 p-4 @min-[640px]/today:p-5">
				{waiting.length > 0 && (
					<ForkRunSection
						title={<Trans>Flows waiting for you</Trans>}
						tone="bg-warning"
						count={waiting.length}
					>
						<ul className="space-y-2">
							{waiting.map((run) => (
								<li key={run.id}>
									<Link
										to="/flows"
										search={{ run: run.id }}
										className="block rounded-lg border border-border/60 px-3 py-2 text-sm hover:bg-fill-hover"
									>
										<span className="font-medium [overflow-wrap:anywhere]">
											{run.title}
										</span>
										<span className="block text-xs text-muted-foreground">
											{i18n._(
												FORK_FLOW_STATE_LABELS[
													run.state === "working" ? "waiting" : run.state
												],
											)}{" "}
											· {run.ruleName}
										</span>
									</Link>
								</li>
							))}
						</ul>
					</ForkRunSection>
				)}
				{flows.error && (
					<p role="alert" className="break-words text-xs text-destructive">
						{flows.error.message}
					</p>
				)}
				<ForkRunGroups
					empty={
						waiting.length === 0 && (
							<p className="flex items-center gap-2 text-sm text-muted-foreground">
								<Check className="size-4 shrink-0 text-success" aria-hidden />
								<Trans>Nothing to check.</Trans>
							</p>
						)
					}
				/>
			</div>
		</ForkTodayPanel>
	);
}
