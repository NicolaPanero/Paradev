import { Trans, useLingui } from "@lingui/react/macro";
import {
	FORK_FLOW_STARTS,
	type ForkAutomationSourceKind,
} from "@superset/shared/fork-integrations";
import { useId } from "react";
import { FORK_AUTOMATION_SOURCES } from "../../../../utils/forkAutomationTemplates";
import { ForkSourceIcon } from "../../../ForkSourceIcon";
import { ForkChoiceCard } from "../ForkChoiceCard";

/** The first choice of a new flow: the event that starts it. */
export function ForkFlowStarts({
	value,
	onChange,
}: {
	value: ForkAutomationSourceKind | null;
	onChange: (kind: ForkAutomationSourceKind) => void;
}) {
	const { i18n } = useLingui();
	const id = useId();
	const cards = (flow: boolean) =>
		FORK_AUTOMATION_SOURCES.filter(
			({ kind }) => FORK_FLOW_STARTS.includes(kind) === flow,
		).map(({ kind, label, description }) => (
			<ForkChoiceCard
				key={kind}
				group={id}
				checked={value === kind}
				onChoose={() => onChange(kind)}
				icon={<ForkSourceIcon kind={kind} className="size-4" />}
				label={i18n._(label)}
			>
				{i18n._(description)}
			</ForkChoiceCard>
		));
	return (
		<fieldset className="min-w-0 space-y-3">
			<legend className="mb-3 text-sm font-semibold">
				<Trans>Where does it start?</Trans>
			</legend>
			<div className="grid gap-3 @min-[640px]/flows:grid-cols-3">
				{cards(true)}
			</div>
			<p className="text-xs text-muted-foreground">
				<Trans>Or run an agent once each time something happens:</Trans>
			</p>
			<div className="grid gap-3 @min-[640px]/flows:grid-cols-3">
				{cards(false)}
			</div>
		</fieldset>
	);
}
