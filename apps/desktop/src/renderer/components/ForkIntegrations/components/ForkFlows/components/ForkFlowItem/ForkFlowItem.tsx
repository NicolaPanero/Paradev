import type { ForkFlowRunView } from "@superset/shared/fork-integrations";
import { useNavigate } from "@tanstack/react-router";
import { useForkOpenPullRequestInApp } from "../../../../hooks/useForkOpenPullRequestInApp/useForkOpenPullRequestInApp";
import { useForkFlowAction } from "../../hooks/useForkFlowAction";
import { ForkFlowCard } from "../ForkFlowCard";

/** A run of this computer, with its actions connected. */
export function ForkFlowItem({
	run,
	highlighted,
}: {
	run: ForkFlowRunView;
	highlighted?: boolean;
}) {
	const navigate = useNavigate();
	const openPullRequest = useForkOpenPullRequestInApp();
	const action = useForkFlowAction(run.id);
	return (
		<ForkFlowCard
			run={run}
			highlighted={highlighted}
			busy={action.isPending}
			error={action.error?.message}
			onAct={action.mutate}
			onOpenPullRequest={openPullRequest}
			onOpenChat={() => {
				if (!run.workspaceId) return;
				void navigate({
					to: "/workspace/$workspaceId",
					params: { workspaceId: run.workspaceId },
					search: run.terminalId
						? {
								terminalId: run.terminalId,
								focusRequestId: crypto.randomUUID(),
							}
						: {},
				});
			}}
		/>
	);
}
