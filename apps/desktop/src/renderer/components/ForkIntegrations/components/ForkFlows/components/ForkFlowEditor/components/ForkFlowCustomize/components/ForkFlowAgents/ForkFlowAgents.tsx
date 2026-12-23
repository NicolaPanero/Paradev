import { Trans } from "@lingui/react/macro";
import type { ForkFlowAgent } from "@superset/shared/fork-integrations";
import type { ForkFlowDraft } from "../../../../../../utils/forkFlowDraft";
import { ForkJiraAutomationAgent } from "../../../../../ForkJiraAutomationAgent";
import { ForkFlowAgentRow } from "./components/ForkFlowAgentRow";

/** Who works at each step. A flow starts with one agent, and another one reviews. */
export function ForkFlowAgents({
	draft,
	others,
	onChange,
}: {
	draft: ForkFlowDraft;
	/** An agent to propose when the user wants a second one. */
	others: ForkFlowAgent;
	onChange: (patch: Partial<ForkFlowDraft>) => void;
}) {
	const projectId = draft.projectId || undefined;
	return (
		<div className="space-y-4">
			<div className="space-y-1.5">
				<h4 className="text-sm font-medium">
					{draft.steps ? (
						<Trans>Agent of the analysis</Trans>
					) : (
						<Trans>Agent</Trans>
					)}
				</h4>
				<ForkJiraAutomationAgent
					value={draft.agent}
					onChange={(agent) => onChange({ agent })}
					chatOnly={!!draft.steps}
					projectId={projectId}
				/>
			</div>
			{draft.steps && (
				<>
					<ForkFlowAgentRow
						title={<Trans>Agent of the change</Trans>}
						same={<Trans>The same as the analysis, in the same chat</Trans>}
						value={draft.implementAgent}
						proposal={others}
						projectId={projectId}
						onChange={(implementAgent) => onChange({ implementAgent })}
					/>
					<ForkFlowAgentRow
						title={<Trans>Agent of the review</Trans>}
						same={<Trans>The same as the analysis, in a new chat</Trans>}
						value={draft.reviewAgent ?? null}
						proposal={others}
						projectId={projectId}
						onChange={(reviewAgent) => onChange({ reviewAgent })}
					/>
				</>
			)}
		</div>
	);
}
