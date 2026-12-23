import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { ForkFlowRunView } from "@superset/shared/fork-integrations";
import { cn } from "@superset/ui/utils";
import { FORK_FLOW_QUESTIONS, FORK_FLOW_REASONS } from "../../../../constants";
import {
	FORK_FLOW_QUEUE,
	FORK_FLOW_REPAIR,
	FORK_FLOW_REVIEW,
	FORK_FLOW_WORK,
} from "./constants";

function message(run: ForkFlowRunView) {
	const { state, step, reason, pullRequest } = run;
	if (state === "waiting") return FORK_FLOW_QUESTIONS[step];
	if (state === "stopped" && reason) return FORK_FLOW_REASONS[reason];
	if (state === "ready")
		return !pullRequest
			? msg({ message: "The change is ready in its workspace." })
			: pullRequest.isDraft
				? msg({
						message:
							"The pull request is a draft. Mark it as ready before you merge it.",
					})
				: msg({
						message: "The pull request is open. Read the recap, then merge it.",
					});
	if (state !== "working") return null;
	if (run.agentState === "waiting_input")
		return msg({ message: "The agent waits for your answer in its chat." });
	if (run.queueReason) return FORK_FLOW_QUEUE[run.queueReason];
	if (step !== "verify") return FORK_FLOW_WORK[step];
	return run.phase === "review"
		? FORK_FLOW_REVIEW
		: run.agentState
			? FORK_FLOW_REPAIR
			: FORK_FLOW_WORK.verify;
}

/** One line on what a run does, asks or needs. */
export function ForkFlowStatus({ run }: { run: ForkFlowRunView }) {
	const { i18n } = useLingui();
	const text = message(run);
	if (!text) return null;
	const { detail } = run;
	return (
		<div className="space-y-1">
			<p
				className={cn(
					"text-sm",
					run.state === "working"
						? run.agentState === "waiting_input"
							? "text-warning"
							: "text-muted-foreground"
						: "font-medium",
				)}
			>
				{i18n._(text)}
			</p>
			{detail && (
				<p
					className={cn(
						"max-h-40 overflow-auto whitespace-pre-wrap text-xs text-muted-foreground [overflow-wrap:anywhere]",
						detail.includes("\n") && "font-mono",
					)}
				>
					{detail}
				</p>
			)}
		</div>
	);
}
