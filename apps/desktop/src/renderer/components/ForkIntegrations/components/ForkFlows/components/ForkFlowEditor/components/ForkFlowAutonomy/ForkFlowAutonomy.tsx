import { Trans, useLingui } from "@lingui/react/macro";
import {
	FORK_FLOW_PRESETS,
	type ForkFlowPreset,
	type ForkFlowSteps,
	forkFlowPreset,
} from "@superset/shared/fork-integrations";
import { useId } from "react";
import { FORK_FLOW_PRESET_TEXTS } from "../../../../constants";
import { forkFlowSteps } from "../../../../utils/forkFlowDraft";
import { ForkChoiceCard } from "../ForkChoiceCard";
import { ForkFlowStepModes } from "./components/ForkFlowStepModes";

/** How much the flow does before it asks the user. */
export function ForkFlowAutonomy({
	steps,
	hasTicket,
	onChange,
}: {
	steps: ForkFlowSteps | null;
	/** Whether the flow can create a ticket: the event has none, and Jira is there. */
	hasTicket: boolean;
	/** Null for an automation that runs its agent once. */
	onChange: (steps: ForkFlowSteps | null) => void;
}) {
	const { i18n } = useLingui();
	const id = useId();
	const chosen = steps && forkFlowPreset(steps, hasTicket);
	return (
		<fieldset className="min-w-0 space-y-3">
			<legend className="mb-3 text-sm font-semibold">
				<Trans>How much does it do by itself?</Trans>
			</legend>
			<div className="grid gap-3 @min-[640px]/flows:grid-cols-2">
				{(Object.keys(FORK_FLOW_PRESETS) as ForkFlowPreset[]).map((preset) => (
					<ForkChoiceCard
						key={preset}
						group={id}
						checked={chosen === preset}
						onChoose={() => onChange(forkFlowSteps(preset, hasTicket))}
						label={i18n._(FORK_FLOW_PRESET_TEXTS[preset].label)}
						note={
							preset === "approve_fix" ? <Trans>Recommended</Trans> : undefined
						}
					>
						{i18n._(FORK_FLOW_PRESET_TEXTS[preset].description)}
					</ForkChoiceCard>
				))}
				<ForkChoiceCard
					group={id}
					checked={!steps}
					onChoose={() => onChange(null)}
					label={<Trans>A single run</Trans>}
				>
					<Trans>
						The agent follows your instructions once and stops. You can go on
						from its result later.
					</Trans>
				</ForkChoiceCard>
			</div>
			{steps && (
				<details open={!chosen || undefined}>
					<summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
						<Trans>Choose step by step what it asks you</Trans>
					</summary>
					<div className="pt-3">
						<ForkFlowStepModes
							steps={steps}
							hasTicket={hasTicket}
							onChange={onChange}
						/>
					</div>
				</details>
			)}
		</fieldset>
	);
}
