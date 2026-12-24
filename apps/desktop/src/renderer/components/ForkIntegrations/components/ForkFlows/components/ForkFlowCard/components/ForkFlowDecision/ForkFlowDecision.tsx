import { Trans, useLingui } from "@lingui/react/macro";
import {
	FORK_FLOW_STEPS,
	type ForkFlowAction,
	type ForkFlowRunView,
} from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Input } from "@superset/ui/input";
import { Label } from "@superset/ui/label";
import { Textarea } from "@superset/ui/textarea";
import { useId, useRef, useState } from "react";
import type { ForkFlowActionRequest } from "../../../../hooks/useForkFlowAction";
import { ForkConfirmButton } from "../../../ForkConfirmButton";
import { ForkFlowMerge } from "../ForkFlowMerge";
import { FORK_FLOW_ACTION_LABELS, FORK_FLOW_APPROVE_LABELS } from "./constants";

/** What the user can answer to a run. The host says which answers it takes. */
export function ForkFlowDecision({
	run,
	busy,
	onAct,
}: {
	run: ForkFlowRunView;
	busy: boolean;
	onAct: (request: ForkFlowActionRequest) => void;
}) {
	const { t, i18n } = useLingui();
	const id = useId();
	const field = useRef<HTMLTextAreaElement>(null);
	const { state, step, reason, pullRequest } = run;
	const question = reason === "needs_info";
	const toAnalysis = state === "waiting" && step === "implement";
	const [writing, setWriting] = useState(question || toAnalysis);
	const [note, setNote] = useState("");
	const [ticket, setTicket] = useState(run.draft);
	const text = note.trim();
	const laterAsks = FORK_FLOW_STEPS.slice(
		FORK_FLOW_STEPS.indexOf(step) + 1,
	).some((next) => run.steps[next] === "ask");
	const actions = run.actions.filter(
		(action) => action !== "approve_all" || laterAsks,
	);
	const main: ForkFlowAction | undefined =
		state === "ready" && !actions.includes("merge") ? "complete" : actions[0];
	const act = (action: ForkFlowAction, method?: string) => {
		if (action === "changes" && !text && reason !== "review_failed") {
			setWriting(true);
			field.current?.focus();
			return;
		}
		onAct({
			action,
			...(text ? { note: text } : {}),
			...(ticket && (action === "approve" || action === "approve_all")
				? { ticket }
				: {}),
			...(method ? { method } : {}),
		});
	};
	const variant = (action: ForkFlowAction) =>
		action === main
			? "default"
			: action === "complete" || action === "discard"
				? "ghost"
				: "outline";
	const changesLabel = question
		? t({ message: "Send the answer" })
		: toAnalysis
			? t({ message: "Send back to the analysis" })
			: writing
				? t({ message: "Send to the agent" })
				: reason === "review_failed"
					? t({ message: "Fix what the review found" })
					: t({ message: "Ask for changes" });
	return (
		<div className="space-y-3">
			{ticket && (
				<div className="space-y-3">
					<div className="space-y-1.5">
						<Label htmlFor={`${id}-summary`}>
							<Trans>Ticket title</Trans>
						</Label>
						<Input
							id={`${id}-summary`}
							maxLength={255}
							value={ticket.summary}
							onChange={(event) =>
								setTicket({ ...ticket, summary: event.target.value })
							}
						/>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor={`${id}-description`}>
							<Trans>Description</Trans>
						</Label>
						<Textarea
							id={`${id}-description`}
							className="max-h-80 min-h-28 resize-y text-xs"
							value={ticket.description}
							onChange={(event) =>
								setTicket({ ...ticket, description: event.target.value })
							}
						/>
					</div>
					{run.ticketTarget && (
						<p className="text-xs text-muted-foreground">
							{run.ticketTarget.projectKey}
							{run.ticketTarget.issueTypeName &&
								` · ${run.ticketTarget.issueTypeName}`}
						</p>
					)}
				</div>
			)}
			{writing && (
				<div className="space-y-1.5">
					<Label htmlFor={`${id}-note`}>
						{question ? (
							<Trans>Your answer</Trans>
						) : toAnalysis ? (
							<Trans>Add something for the agent (optional)</Trans>
						) : (
							<Trans>What must change?</Trans>
						)}
					</Label>
					<Textarea
						id={`${id}-note`}
						ref={field}
						autoFocus={!question && !toAnalysis}
						className="min-h-16 resize-y"
						value={note}
						onChange={(event) => setNote(event.target.value)}
					/>
				</div>
			)}
			<div className="flex flex-wrap items-center gap-2">
				{actions.map((action) =>
					action === "merge" ? (
						pullRequest && (
							<ForkFlowMerge
								key={action}
								pullRequest={pullRequest}
								disabled={busy}
								onMerge={(method) => act(action, method)}
							/>
						)
					) : action === "discard" ? (
						<ForkConfirmButton
							key={action}
							size="sm"
							variant="ghost"
							className="text-muted-foreground"
							disabled={busy}
							question={
								state === "working" ? (
									<Trans>
										Stop the agent and discard this flow? What it already did
										stays: the workspace, the ticket and the pull request.
									</Trans>
								) : (
									<Trans>
										Discard this flow? What it already did stays: the workspace,
										the ticket and the pull request.
									</Trans>
								)
							}
							confirm={<Trans>Discard</Trans>}
							onConfirm={() => act(action)}
						>
							<Trans>Discard</Trans>
						</ForkConfirmButton>
					) : (
						<Button
							key={action}
							type="button"
							size="sm"
							variant={variant(action)}
							disabled={
								busy ||
								(action === "approve" && !!ticket && !ticket.summary.trim())
							}
							onClick={() => act(action)}
						>
							{action === "approve"
								? i18n._(FORK_FLOW_APPROVE_LABELS[step])
								: action === "changes"
									? changesLabel
									: i18n._(FORK_FLOW_ACTION_LABELS[action])}
						</Button>
					),
				)}
			</div>
		</div>
	);
}
