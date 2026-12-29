import { Trans } from "@lingui/react/macro";
import type { ForkJiraMove } from "@superset/shared/fork-integrations";
import { cn } from "@superset/ui/utils";

const PROBLEMS = ["done", "no_transition", "needs_fields", "failed"];

/** Tells what a run did with the Jira status of its issue. */
export function ForkJiraMoveNote({ move }: { move: ForkJiraMove }) {
	const { outcome, detail } = move;
	const status = move.status ?? "";
	if (outcome === "kept") return null;
	return (
		<p
			className={cn(
				"break-words text-xs",
				PROBLEMS.includes(outcome) ? "text-warning" : "text-muted-foreground",
			)}
		>
			{outcome === "moved" ? (
				<Trans>Jira status changed to {status}.</Trans>
			) : outcome === "already" ? (
				<Trans>The Jira issue was already in {status}.</Trans>
			) : outcome === "started" ? (
				<Trans>
					Jira status not changed: the issue was already in progress ({status}).
				</Trans>
			) : outcome === "done" ? (
				<Trans>
					Jira status not changed: the issue is already closed ({status}).
				</Trans>
			) : outcome === "no_transition" ? (
				<Trans>
					Jira status not changed: the workflow does not allow this move from{" "}
					{status}.
				</Trans>
			) : outcome === "needs_fields" ? (
				<Trans>
					Jira status not changed: this move needs fields that you must fill in
					Jira.
				</Trans>
			) : (
				<Trans>Jira status not changed: {detail}</Trans>
			)}
		</p>
	);
}
