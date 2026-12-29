import { Trans, useLingui } from "@lingui/react/macro";
import { Input } from "@superset/ui/input";
import { useId } from "react";
import type { ForkFlowDraft } from "../../../../../../utils/forkFlowDraft";
import { FORK_SELECT } from "../../../../constants";
import { ForkField } from "../../../ForkField";

/** How often an event can start a run, and what happens when an agent does not start. */
export function ForkFlowRunOptions({
	draft,
	onChange,
}: {
	draft: ForkFlowDraft;
	onChange: (patch: Partial<ForkFlowDraft>) => void;
}) {
	const { t } = useLingui();
	const id = useId();
	const { kind, botId } = draft;
	return (
		<>
			{kind === "jira" && (
				<ForkField
					id={`${id}-again`}
					label={<Trans>Run again on the same issue</Trans>}
				>
					<select
						id={`${id}-again`}
						className={FORK_SELECT}
						value={draft.refire}
						onChange={(event) =>
							onChange({
								refire:
									event.target.value === "status_change"
										? "status_change"
										: "never",
							})
						}
					>
						<option value="never">{t({ message: "Never" })}</option>
						<option value="status_change">
							{t({ message: "When its status changes and it still matches" })}
						</option>
					</select>
				</ForkField>
			)}
			{(kind === "pr_comments" || kind === "ci_failure") && (
				<ForkField
					id={`${id}-limit`}
					label={<Trans>Runs per pull request at most</Trans>}
				>
					<Input
						id={`${id}-limit`}
						type="number"
						min={1}
						max={50}
						placeholder="∞"
						value={draft.targetLimit ?? ""}
						onChange={(event) =>
							onChange({ targetLimit: Number(event.target.value) || null })
						}
					/>
				</ForkField>
			)}
			{botId === null && (
				<ForkField
					id={`${id}-launch`}
					label={<Trans>Launch attempts</Trans>}
					hint={
						<Trans>
							A launch that fails is tried again after 1, 5 and 15 minutes.
							Three failures in a row pause the automation.
						</Trans>
					}
				>
					<Input
						id={`${id}-launch`}
						type="number"
						min={1}
						max={5}
						value={draft.retryLimit}
						onChange={(event) =>
							onChange({
								retryLimit: Math.min(
									5,
									Math.max(1, Number(event.target.value) || 1),
								),
							})
						}
					/>
				</ForkField>
			)}
		</>
	);
}
