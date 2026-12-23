import { Trans, useLingui } from "@lingui/react/macro";
import type {
	ForkFlowRunState,
	ForkFlowRunView,
} from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { cn } from "@superset/ui/utils";
import { MessageSquare } from "lucide-react";
import { ForkRelativeTime } from "../../../ForkRelativeTime";
import { FORK_FLOW_STATE_LABELS } from "../../constants";
import type { ForkFlowActionRequest } from "../../hooks/useForkFlowAction";
import { ForkFlowDecision } from "./components/ForkFlowDecision";
import { ForkFlowLinks } from "./components/ForkFlowLinks";
import { ForkFlowProgress } from "./components/ForkFlowProgress";
import { ForkFlowRecap } from "./components/ForkFlowRecap";
import { ForkFlowStatus } from "./components/ForkFlowStatus";

const TONES: Record<ForkFlowRunState, string> = {
	working: "bg-primary/10 text-primary",
	waiting: "bg-warning/15 text-warning",
	stopped: "bg-destructive/15 text-destructive",
	ready: "bg-success/15 text-success",
	done: "bg-muted text-muted-foreground",
	discarded: "bg-muted text-muted-foreground",
};

/** One problem on its way to a fix: where it is, what it found, what it asks. */
export function ForkFlowCard({
	run,
	busy,
	error,
	highlighted = false,
	onAct,
	onOpenChat,
	onOpenPullRequest,
}: {
	run: ForkFlowRunView;
	busy: boolean;
	error?: string;
	highlighted?: boolean;
	onAct: (request: ForkFlowActionRequest) => void;
	onOpenChat: () => void;
	onOpenPullRequest: (url: string) => boolean;
}) {
	const { i18n } = useLingui();
	const { state } = run;
	const asks = state === "waiting" || state === "stopped" || state === "ready";
	const hasRecap =
		!!run.sentry ||
		!!run.checks ||
		!!run.changes ||
		Object.keys(run.reports).length > 0;
	return (
		<article
			aria-label={run.title}
			className={cn(
				"min-w-0 space-y-4 rounded-xl border border-border/70 bg-card p-4 text-card-foreground",
				highlighted && "border-primary/60 ring-2 ring-primary/20",
			)}
		>
			<header className="flex items-start gap-3">
				<div className="min-w-0 flex-1 space-y-1.5">
					<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<span
							className={cn(
								"rounded px-1.5 py-0.5 text-[11px] font-medium",
								TONES[state],
							)}
						>
							{i18n._(FORK_FLOW_STATE_LABELS[state])}
						</span>
						<ForkFlowLinks run={run} onOpenPullRequest={onOpenPullRequest} />
						<span className="text-xs text-muted-foreground">
							{run.ruleName} ·{" "}
							<ForkRelativeTime value={new Date(run.updatedAt).toISOString()} />
						</span>
					</div>
					<h3 className="text-sm font-semibold leading-snug [overflow-wrap:anywhere]">
						{run.title}
					</h3>
				</div>
				{run.workspaceId && (
					<Button
						type="button"
						size="xs"
						variant="outline"
						className="shrink-0"
						onClick={onOpenChat}
					>
						<MessageSquare className="size-3.5" aria-hidden />
						{run.terminalId ? (
							<Trans>Open chat</Trans>
						) : (
							<Trans>Open workspace</Trans>
						)}
					</Button>
				)}
			</header>
			<ForkFlowProgress run={run} />
			<ForkFlowStatus run={run} />
			{hasRecap &&
				(asks ? (
					<ForkFlowRecap run={run} />
				) : (
					<details className="group/recap">
						<summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
							<Trans>Recap</Trans>
						</summary>
						<div className="pt-3">
							<ForkFlowRecap run={run} />
						</div>
					</details>
				))}
			{run.actions.length > 0 && (
				<ForkFlowDecision
					key={`${state}:${run.step}:${run.reason}`}
					run={run}
					busy={busy}
					onAct={onAct}
				/>
			)}
			{error && (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			)}
		</article>
	);
}
