import { Trans } from "@lingui/react/macro";
import type { ForkFlowRunView } from "@superset/shared/fork-integrations";
import { useEffect, useRef } from "react";
import { ForkRunGroups } from "../../../ForkAutomationRuns/components/ForkRunGroups";
import { ForkRunSection } from "../../../ForkRunSection";
import { forkFlowNeedsUser } from "../../utils/forkFlowAlert";
import { ForkFlowItem } from "../ForkFlowItem";

const SECTIONS = [
	{
		state: "waiting",
		tone: "bg-warning",
		title: <Trans>Waiting for you</Trans>,
	},
	{
		state: "stopped",
		tone: "bg-destructive",
		title: <Trans>Stopped</Trans>,
	},
	{
		state: "ready",
		tone: "bg-success",
		title: <Trans>Ready for the last look</Trans>,
	},
	{
		state: "working",
		tone: "bg-primary",
		title: <Trans>In progress</Trans>,
	},
] as const;

/** What the flows do now, first what needs the user. */
export function ForkFlowActivity({
	runs,
	highlighted,
}: {
	runs: ForkFlowRunView[];
	/** The run that the user came to see. */
	highlighted?: string;
}) {
	const target = useRef<HTMLDivElement>(null);
	const found = runs.some((run) => run.id === highlighted);
	useEffect(() => {
		if (found && highlighted)
			target.current?.scrollIntoView({ block: "start" });
	}, [found, highlighted]);
	const closed = runs.find(
		(run) =>
			run.id === highlighted &&
			(run.state === "done" || run.state === "discarded"),
	);
	const groups = SECTIONS.map((section) => ({
		...section,
		items: runs.filter(
			(run) =>
				(run.state === "working" && forkFlowNeedsUser(run)
					? "waiting"
					: run.state) === section.state,
		),
	})).filter(({ items }) => items.length > 0);
	const list = (items: ForkFlowRunView[]) => (
		<div className="space-y-4">
			{items.map((run) => (
				<div
					key={run.id}
					ref={run.id === highlighted ? target : undefined}
					className="scroll-mt-4"
				>
					<ForkFlowItem run={run} highlighted={run.id === highlighted} />
				</div>
			))}
		</div>
	);
	return (
		<div className="space-y-8">
			{closed && list([closed])}
			{groups.map(({ state, tone, title, items }) => (
				<ForkRunSection
					key={state}
					title={title}
					tone={tone}
					count={items.length}
				>
					{list(items)}
				</ForkRunSection>
			))}
			<ForkRunGroups
				empty={
					groups.length === 0 && (
						<p className="rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">
							<Trans>
								Nothing needs you now. Each new problem that starts a flow shows
								up here.
							</Trans>
						</p>
					)
				}
			/>
		</div>
	);
}
