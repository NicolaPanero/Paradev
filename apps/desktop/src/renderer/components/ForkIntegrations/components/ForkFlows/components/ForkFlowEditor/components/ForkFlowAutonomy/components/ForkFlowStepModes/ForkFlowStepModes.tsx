import { Trans, useLingui } from "@lingui/react/macro";
import {
	FORK_FLOW_STEP_MODES,
	FORK_FLOW_STEPS,
	type ForkFlowStepMode,
	type ForkFlowSteps,
} from "@superset/shared/fork-integrations";
import { useId } from "react";
import {
	FORK_FLOW_MODE_LABELS,
	FORK_FLOW_STEP_LABELS,
} from "../../../../../../constants";

/** What the flow does at each step. The merge is always the user's. */
export function ForkFlowStepModes({
	steps,
	hasTicket,
	onChange,
}: {
	steps: ForkFlowSteps;
	hasTicket: boolean;
	onChange: (steps: ForkFlowSteps) => void;
}) {
	const { i18n } = useLingui();
	const id = useId();
	return (
		<ul className="divide-y divide-border/60 rounded-xl border border-border/70 text-sm">
			{FORK_FLOW_STEPS.filter((step) => step !== "ticket" || hasTicket).map(
				(step) => (
					<li
						key={step}
						className="flex items-center justify-between gap-3 px-3 py-1.5"
					>
						<label htmlFor={`${id}-${step}`}>
							{i18n._(FORK_FLOW_STEP_LABELS[step])}
						</label>
						<select
							id={`${id}-${step}`}
							className="h-8 rounded-md border bg-background px-2 text-xs"
							value={steps[step]}
							onChange={(event) =>
								onChange({
									...steps,
									[step]: event.target.value as ForkFlowStepMode,
								})
							}
						>
							{FORK_FLOW_STEP_MODES[step].map((mode) => (
								<option key={mode} value={mode}>
									{i18n._(FORK_FLOW_MODE_LABELS[mode])}
								</option>
							))}
						</select>
					</li>
				),
			)}
			<li className="flex h-11 items-center justify-between gap-3 px-3 text-muted-foreground">
				<Trans context="flow step">Merge</Trans>
				<span className="px-2 text-xs">
					<Trans>Always you</Trans>
				</span>
			</li>
		</ul>
	);
}
