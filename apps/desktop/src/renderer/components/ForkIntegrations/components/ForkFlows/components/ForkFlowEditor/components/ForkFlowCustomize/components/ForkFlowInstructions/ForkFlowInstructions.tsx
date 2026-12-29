import { Trans } from "@lingui/react/macro";
import { Textarea } from "@superset/ui/textarea";
import { useId } from "react";
import type { ForkFlowDraft } from "../../../../../../utils/forkFlowDraft";
import { ForkField } from "../../../ForkField";

/** What each agent is told. Paradev adds the problem and the rules of the step. */
export function ForkFlowInstructions({
	draft,
	onChange,
}: {
	draft: ForkFlowDraft;
	onChange: (patch: Partial<ForkFlowDraft>) => void;
}) {
	const id = useId();
	const fields = [
		{ key: "prompt", label: <Trans>Instructions for the analysis</Trans> },
		{
			key: "implementPrompt",
			label: <Trans>Instructions for the change</Trans>,
		},
		{ key: "reviewPrompt", label: <Trans>Instructions for the review</Trans> },
	] as const;
	return (
		<>
			{fields.map(({ key, label }) => (
				<ForkField key={key} id={`${id}-${key}`} label={label}>
					<Textarea
						id={`${id}-${key}`}
						className="min-h-20 resize-y text-xs"
						value={draft[key]}
						onChange={(event) => onChange({ [key]: event.target.value })}
					/>
				</ForkField>
			))}
			<p className="text-xs text-muted-foreground">
				<Trans>
					Paradev adds the problem and what the step must return. An agent never
					pushes, opens pull requests or writes to Jira: Paradev does it.
				</Trans>
			</p>
		</>
	);
}
