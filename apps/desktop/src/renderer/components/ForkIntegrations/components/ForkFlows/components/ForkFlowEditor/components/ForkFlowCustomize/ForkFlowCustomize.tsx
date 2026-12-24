import { Trans } from "@lingui/react/macro";
import { useFormat } from "@superset/i18n/react";
import type { ForkFlowAgent } from "@superset/shared/fork-integrations";
import { Checkbox } from "@superset/ui/checkbox";
import { Input } from "@superset/ui/input";
import { type ReactNode, useId } from "react";
import { useHostTagFolders } from "renderer/hooks/host-projects/useHostTagFolders";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import type { ForkFlowDraft } from "../../../../utils/forkFlowDraft";
import { ForkField } from "../ForkField";
import { ForkFlowAgents } from "./components/ForkFlowAgents";
import { ForkFlowFolder } from "./components/ForkFlowFolder";
import { ForkFlowInstructions } from "./components/ForkFlowInstructions";
import { ForkFlowRunOptions } from "./components/ForkFlowRunOptions";

/** Everything that already has a good value, for a user who wants another one. */
export function ForkFlowCustomize({
	draft,
	name,
	others,
	status,
	onChange,
}: {
	draft: ForkFlowDraft;
	/** The name the flow gets when the user writes none. */
	name: string;
	others: ForkFlowAgent;
	/** The Jira status control, for a flow that has a ticket. */
	status: ReactNode;
	onChange: (patch: Partial<ForkFlowDraft>) => void;
}) {
	const id = useId();
	const { formatNumber } = useFormat();
	const { workspaces } = useHostWorkspaces();
	const { tagFolders } = useHostTagFolders();
	const { kind, projectId, steps, checkTries } = draft;
	const forBot = draft.botId !== null;
	const tries = formatNumber(checkTries);
	const inWorkspace = kind === "pr_comments" || kind === "ci_failure";
	return (
		<div className="space-y-5">
			<ForkField id={`${id}-name`} label={<Trans>Name</Trans>}>
				<Input
					id={`${id}-name`}
					maxLength={200}
					placeholder={name}
					value={draft.name}
					onChange={(event) => onChange({ name: event.target.value })}
				/>
			</ForkField>
			{!forBot && (
				<ForkFlowAgents draft={draft} others={others} onChange={onChange} />
			)}
			{steps && <ForkFlowInstructions draft={draft} onChange={onChange} />}
			{!forBot && (
				<ForkField
					id={`${id}-check`}
					label={<Trans>Check command (optional)</Trans>}
					hint={
						steps ? (
							<Trans>
								It runs in the workspace after the change. When it fails, the
								agent repairs the code, at most {tries} times. Without it, only
								the review checks the result.
							</Trans>
						) : (
							<Trans>
								It runs in the workspace when the agent ends. Exit code 0 marks
								the run as verified. Without it, you mark it yourself.
							</Trans>
						)
					}
				>
					<Input
						id={`${id}-check`}
						className="font-mono text-xs"
						placeholder="bun test"
						value={draft.checkCommand}
						onChange={(event) => onChange({ checkCommand: event.target.value })}
					/>
				</ForkField>
			)}
			{steps && steps.pull_request !== "off" && (
				<div className="space-y-2">
					<ForkField
						id={`${id}-target`}
						label={<Trans>Target branch</Trans>}
						hint={
							<Trans>
								Leave it empty to use the branch that the workspace starts from.
							</Trans>
						}
					>
						<Input
							id={`${id}-target`}
							className="font-mono text-xs"
							value={draft.targetBranch}
							onChange={(event) =>
								onChange({ targetBranch: event.target.value })
							}
						/>
					</ForkField>
					<div className="flex items-center gap-2 text-sm">
						<Checkbox
							id={`${id}-draft`}
							checked={draft.draftPullRequest}
							onCheckedChange={(checked) =>
								onChange({ draftPullRequest: checked === true })
							}
						/>
						<label htmlFor={`${id}-draft`}>
							<Trans>Open the pull request as a draft</Trans>
						</label>
					</div>
				</div>
			)}
			{!inWorkspace && !forBot && (
				<ForkFlowFolder
					value={draft.tags}
					onChange={(tags) => onChange({ tags })}
					names={
						new Map(
							tagFolders
								.filter((folder) => folder.scope === projectId)
								.flatMap(({ tag, displayName }) =>
									displayName ? [[tag, displayName]] : [],
								),
						)
					}
					known={workspaces
						.filter((workspace) => workspace.projectId === projectId)
						.flatMap((workspace) => workspace.tags ?? [])}
				/>
			)}
			{status}
			<ForkFlowRunOptions draft={draft} onChange={onChange} />
		</div>
	);
}
