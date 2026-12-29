import { Trans, useLingui } from "@lingui/react/macro";
import type { ForkFlowPullRequest } from "@superset/shared/fork-integrations";
import { GitMerge } from "lucide-react";
import { useState } from "react";
import { ForkConfirmButton } from "../../../ForkConfirmButton";
import { FORK_MERGE_METHODS } from "./constants";

/** The user's last word: merges the pull request with the chosen method. */
export function ForkFlowMerge({
	pullRequest,
	disabled,
	onMerge,
}: {
	pullRequest: ForkFlowPullRequest;
	disabled: boolean;
	onMerge: (method: string | undefined) => void;
}) {
	const { t, i18n } = useLingui();
	const { repository, mergeMethods, defaultMergeMethod } = pullRequest;
	const [chosen, setChosen] = useState(defaultMergeMethod);
	const methods = FORK_MERGE_METHODS[repository.provider].filter(
		({ id }) => !mergeMethods?.length || mergeMethods.includes(id),
	);
	const method = (methods.find(({ id }) => id === chosen) ?? methods[0])?.id;
	return (
		<ForkConfirmButton
			size="sm"
			disabled={disabled}
			question={<Trans>Merge this pull request?</Trans>}
			confirm={<Trans>Confirm merge</Trans>}
			confirmVariant="default"
			onConfirm={() => onMerge(method)}
			details={
				methods.length > 1 && (
					<select
						aria-label={t({ message: "Merge method" })}
						className="h-8 w-full rounded-md border bg-background px-2 text-sm"
						value={method}
						onChange={(event) => setChosen(event.target.value)}
					>
						{methods.map(({ id, label }) => (
							<option key={id} value={id}>
								{i18n._(label)}
							</option>
						))}
					</select>
				)
			}
		>
			<GitMerge className="size-3.5" aria-hidden />
			<Trans>Merge</Trans>
		</ForkConfirmButton>
	);
}
