import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { cn } from "@superset/ui/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";
import type { ForkListedRule } from "../../types";
import { FORK_AUTOMATION_SOURCES } from "../../utils/forkAutomationTemplates";
import { forkFlowErrorText } from "../../utils/forkFlowErrorText";
import { forkQueryProject } from "../../utils/forkQueryProject";
import { ForkAutomationStatus } from "../ForkAutomationStatus";
import { ForkConfirmButton } from "../ForkConfirmButton";
import { ForkSourceIcon } from "../ForkSourceIcon";
import { ForkRuleFacts } from "./components/ForkRuleFacts";
import { ForkRulePreview } from "./components/ForkRulePreview";
import { ForkRuleRunPanel } from "./components/ForkRuleRunPanel";

type Panel = "run" | "preview" | "enable";

/** An automation: what starts it, whether it is on, and how to start it now. */
export function ForkAutomationRuleCard({
	rule,
	initialPanel = null,
	onEdit,
	onRuns,
	onStarted,
}: {
	rule: ForkListedRule;
	initialPanel?: "run" | null;
	onEdit: () => void;
	onRuns: () => void;
	/** With the run to look at, when the automation is a flow. */
	onStarted: (flowRunId: string | null) => void;
}) {
	const { i18n } = useLingui();
	const { client, hostUrl } = useForkConnections();
	const cache = useQueryClient();
	const [panel, setPanel] = useState<Panel | null>(initialPanel);
	const kind = rule.options?.sourceKind ?? "jira";
	const forBot = !!rule.options?.botId;
	const source = FORK_AUTOMATION_SOURCES.find((item) => item.kind === kind);
	const paused = rule.options?.pausedReason;
	const off = !rule.enabled || !!paused;
	const ticket = rule.options?.flow?.ticket;
	const jiraAccount =
		kind === "jira" && !forBot
			? rule.connectionId
			: (ticket?.connectionId ?? "");
	const jiraProject =
		kind === "jira" ? forkQueryProject(rule.jql) : ticket?.projectKey;
	const change = useMutation({
		networkMode: "always",
		retry: false,
		mutationFn: (
			action:
				| { enabled: boolean; backlog?: "skip" | "run" }
				| { enabled?: undefined },
		) => {
			const api = required(client).forkTasks;
			return action.enabled === undefined
				? api.automationDelete.mutate({ id: rule.id })
				: api.automationEnable.mutate({ id: rule.id, ...action });
		},
		onSuccess: () => setPanel(null),
		onSettled: () =>
			Promise.all(
				["automations", "automation-attempts", "flow-runs"].map((resource) =>
					cache.invalidateQueries({
						queryKey: ["fork-integrations", hostUrl, resource],
					}),
				),
			),
	});
	const toggle = (next: Panel) => setPanel(panel === next ? null : next);
	return (
		<article
			aria-label={rule.name}
			className="min-w-0 space-y-3 rounded-xl border border-border/70 bg-card p-4 text-card-foreground"
		>
			<header className="flex flex-wrap items-center gap-2">
				<span
					className={cn(
						"size-2 shrink-0 rounded-full",
						off ? "bg-muted-foreground/60" : "bg-success",
					)}
					aria-hidden
				/>
				<ForkSourceIcon kind={kind} className="size-4" />
				<h3 className="min-w-32 flex-1 text-sm font-semibold [overflow-wrap:anywhere]">
					{rule.name}
				</h3>
				{kind !== "manual" && (
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={change.isPending}
						onClick={() =>
							off && rule.initialized && kind !== "schedule"
								? toggle("enable")
								: change.mutate({ enabled: off })
						}
					>
						{off ? <Trans>Enable</Trans> : <Trans>Pause</Trans>}
					</Button>
				)}
				<Button type="button" size="sm" variant="ghost" onClick={onEdit}>
					<Trans>Edit</Trans>
				</Button>
				<ForkConfirmButton
					size="sm"
					variant="ghost"
					disabled={change.isPending}
					question={
						<Trans>
							Delete this automation and the history of its runs? Workspaces,
							tickets and pull requests stay.
						</Trans>
					}
					confirm={<Trans>Delete</Trans>}
					onConfirm={() => change.mutate({})}
				>
					<Trans>Delete</Trans>
				</ForkConfirmButton>
			</header>
			{source && !forBot && kind !== "jira" && kind !== "sentry" && (
				<p className="text-xs text-muted-foreground">
					{i18n._(source.description)}
				</p>
			)}
			<ForkRuleFacts rule={rule} />
			{jiraAccount && (
				<p className="text-xs">
					<span className="text-muted-foreground">
						<Trans>Jira status on start</Trans>
					</span>{" "}
					·{" "}
					<ForkAutomationStatus
						issueKey={jiraProject}
						connectionId={jiraAccount}
						start={rule.jiraStart}
					/>
				</p>
			)}
			{panel === "enable" && off && (
				<div className="space-y-2 rounded-md bg-muted/40 p-3">
					<p className="text-xs">
						<Trans>
							What should happen to the matches that arrived during the pause?
						</Trans>
					</p>
					<div className="flex flex-wrap gap-2">
						<Button
							type="button"
							size="xs"
							variant={paused ? "outline" : "default"}
							disabled={change.isPending}
							onClick={() => change.mutate({ enabled: true, backlog: "skip" })}
						>
							<Trans>Skip them and start from now</Trans>
						</Button>
						<Button
							type="button"
							size="xs"
							variant={paused ? "default" : "outline"}
							disabled={change.isPending}
							onClick={() => change.mutate({ enabled: true, backlog: "run" })}
						>
							<Trans>Run them too</Trans>
						</Button>
					</div>
				</div>
			)}
			{paused && (
				<p role="alert" className="text-xs text-warning">
					{paused}
				</p>
			)}
			{rule.error && (
				<p role="alert" className="text-xs text-destructive">
					{forkFlowErrorText(rule.error)}
				</p>
			)}
			{change.error && (
				<p role="alert" className="text-xs text-destructive">
					{forkFlowErrorText(change.error.message)}
				</p>
			)}
			<div className="flex flex-wrap gap-1">
				<Button
					type="button"
					size="xs"
					variant={panel === "run" ? "secondary" : "ghost"}
					aria-pressed={panel === "run"}
					onClick={() => toggle("run")}
				>
					<Trans>Run now</Trans>
				</Button>
				{kind !== "manual" && (
					<Button
						type="button"
						size="xs"
						variant={panel === "preview" ? "secondary" : "ghost"}
						aria-pressed={panel === "preview"}
						onClick={() => toggle("preview")}
					>
						<Trans>Preview</Trans>
					</Button>
				)}
				<Button type="button" size="xs" variant="ghost" onClick={onRuns}>
					{forBot ? <Trans>Open the bot</Trans> : <Trans>Runs</Trans>}
					{!!rule.attention && (
						<span className="ml-1 rounded-full bg-destructive px-1.5 text-[10px] text-destructive-foreground">
							{rule.attention}
						</span>
					)}
				</Button>
			</div>
			{panel === "run" && (
				<ForkRuleRunPanel rule={rule} onStarted={onStarted} />
			)}
			{panel === "preview" && <ForkRulePreview rule={rule} />}
		</article>
	);
}
