import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { formatNumber } from "@superset/i18n/format";
import type { ForkJiraStart } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Input } from "@superset/ui/input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";
import { ForkAutomationRuns } from "../../../ForkAutomationRuns";
import { ForkRelativeTime } from "../../../ForkRelativeTime";
import { FORK_AUTOMATION_SOURCES } from "../../utils/forkAutomationTemplates";
import { forkQueryProject } from "../../utils/forkQueryProject";
import { ForkAutomationStatus } from "../ForkAutomationStatus";

const EXAMPLE_ISSUE = "APP-123";

const PREVIEW_LABELS = {
	start: msg({ message: "Would start" }),
	handled: msg({ message: "Already handled" }),
	baseline: msg({ message: "Recorded on enable, not started" }),
	limit: msg({ message: "Run limit reached" }),
	missed: msg({ message: "Too late, skipped" }),
} as const;

export interface ForkAutomationRule {
	id: string;
	name: string;
	jql: string;
	enabled: boolean;
	initialized?: boolean;
	error: string | null;
	checkedAt: number | null;
	attention?: number;
	active?: number;
	queued?: number;
	running?: number;
	jiraStart?: ForkJiraStart;
	connectionId?: string;
	options?: {
		sourceKind: string;
		pausedReason: string | null;
	} | null;
	launch: { surface: string; model: string | null } | null;
}

export function ForkAutomationRuleCard({
	rule,
	onEdit,
	onRuns,
}: {
	rule: ForkAutomationRule;
	onEdit?: () => void;
	onRuns?: () => void;
}) {
	const { i18n } = useLingui();
	const { client, hostUrl, data } = useForkConnections();
	const cache = useQueryClient();
	const v2 = (data?.version ?? 0) >= 9;
	const [panel, setPanel] = useState<
		"runs" | "preview" | "run" | "enable" | null
	>(null);
	const [taskKey, setTaskKey] = useState("");
	const kind = rule.options?.sourceKind ?? "jira";
	const source = FORK_AUTOMATION_SOURCES.find((s) => s.kind === kind);
	const runs = () => (onRuns ? onRuns() : setPanel("runs"));
	const refresh = () =>
		cache.invalidateQueries({
			queryKey: ["fork-integrations", hostUrl, "automations"],
		});
	const preview = useQuery({
		queryKey: ["fork-integrations", hostUrl, "automation-preview", rule.id],
		queryFn: () =>
			required(client).forkTasks.automationPreview.query({ id: rule.id }),
		enabled: !!client && panel === "preview",
		retry: false,
	});
	const mutation = useMutation({
		networkMode: "always",
		retry: false,
		mutationFn: async (
			action:
				| { kind: "enable"; enabled: boolean; backlog?: "skip" | "run" }
				| { kind: "delete" }
				| { kind: "run"; dryRun: boolean },
		) => {
			const api = required(client).forkTasks;
			if (action.kind === "enable")
				return api.automationEnable.mutate({
					id: rule.id,
					enabled: action.enabled,
					backlog: action.backlog,
				});
			if (action.kind === "delete")
				return api.automationDelete.mutate({ id: rule.id });
			return api.automationRunNow.mutate({
				id: rule.id,
				taskKey: kind === "jira" ? taskKey.trim().toUpperCase() : undefined,
				dryRun: action.dryRun,
			});
		},
		onSuccess: (result, action) => {
			if (action.kind === "run" && !action.dryRun) runs();
			if (action.kind === "enable") setPanel(null);
			void refresh();
			void cache.invalidateQueries({
				queryKey: ["fork-integrations", hostUrl, "automation-attempts"],
			});
			return result;
		},
	});
	const dryRun =
		mutation.data && "dryRun" in mutation.data && mutation.data.dryRun
			? mutation.data
			: null;
	const paused = rule.options?.pausedReason;
	const off = !rule.enabled || !!paused;
	const active = rule.active ?? 0;
	const project = kind === "jira" ? forkQueryProject(rule.jql) : "";
	const issueKey = taskKey.trim().toUpperCase();
	const targetKey =
		panel === "run" && /^[A-Z][A-Z0-9_]*-\d+$/.test(issueKey)
			? issueKey
			: project;
	return (
		<div className="space-y-2 rounded-lg border p-3">
			<div className="flex flex-wrap items-center gap-2">
				<span
					className={
						rule.enabled && !paused
							? "size-2 rounded-full bg-success"
							: "size-2 rounded-full bg-muted-foreground/60"
					}
					aria-hidden
				/>
				<span className="min-w-32 flex-1 break-words text-sm font-medium">
					{rule.name}
				</span>
				{v2 && source && (
					<span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
						{i18n._(source.label)}
					</span>
				)}
				<Button
					size="sm"
					variant="outline"
					disabled={mutation.isPending}
					onClick={() =>
						off && rule.initialized && kind !== "schedule"
							? setPanel(panel === "enable" ? null : "enable")
							: mutation.mutate({ kind: "enable", enabled: off })
					}
				>
					{off ? <Trans>Enable</Trans> : <Trans>Pause</Trans>}
				</Button>
				{v2 && onEdit && (
					<Button size="sm" variant="ghost" onClick={onEdit}>
						<Trans>Edit</Trans>
					</Button>
				)}
				<Button
					size="sm"
					variant="ghost"
					disabled={mutation.isPending}
					onClick={() => mutation.mutate({ kind: "delete" })}
				>
					<Trans>Delete</Trans>
				</Button>
			</div>
			<p className="text-xs text-muted-foreground">
				{rule.launch &&
					(rule.launch.surface === "chat" ? (
						<Trans>ACP chat</Trans>
					) : (
						<Trans>Terminal</Trans>
					))}
				{rule.launch?.model ? ` · ${rule.launch.model}` : ""}
				{rule.checkedAt && (
					<>
						{" · "}
						<Trans>checked</Trans>{" "}
						<ForkRelativeTime value={new Date(rule.checkedAt).toISOString()} />
					</>
				)}
				{rule.running !== undefined && (
					<>
						{" "}
						· <Trans>Running</Trans> {formatNumber(rule.running)} ·{" "}
						<Trans>Queued</Trans> {formatNumber(rule.queued ?? 0)}
					</>
				)}
				{rule.running === undefined && !!rule.active && (
					<>
						{" · "}
						<Trans>{active} in progress</Trans>
					</>
				)}
			</p>
			{panel === "enable" && off && (
				<div className="space-y-2 rounded-md bg-muted/40 p-2">
					<p className="text-xs">
						<Trans>
							What should happen to the matches that arrived during the pause?
						</Trans>
					</p>
					<div className="flex flex-wrap gap-2">
						<Button
							size="xs"
							variant={paused ? "outline" : "default"}
							disabled={mutation.isPending}
							onClick={() =>
								mutation.mutate({
									kind: "enable",
									enabled: true,
									backlog: "skip",
								})
							}
						>
							<Trans>Skip them and start from now</Trans>
						</Button>
						<Button
							size="xs"
							variant={paused ? "default" : "outline"}
							disabled={mutation.isPending}
							onClick={() =>
								mutation.mutate({
									kind: "enable",
									enabled: true,
									backlog: "run",
								})
							}
						>
							<Trans>Run them too</Trans>
						</Button>
					</div>
				</div>
			)}
			{kind === "jira" && rule.jiraStart && rule.connectionId && (
				<p className="text-xs">
					<span className="text-muted-foreground">
						<Trans>Jira status on start</Trans>
					</span>{" "}
					·{" "}
					{rule.jiraStart === "inherit" && targetKey && (
						<>
							<Trans>Use project workflow</Trans> ·{" "}
						</>
					)}
					<ForkAutomationStatus
						issueKey={targetKey}
						connectionId={rule.connectionId}
						start={rule.jiraStart}
					/>
				</p>
			)}
			{kind === "jira" && (
				<p className="break-all font-mono text-xs text-muted-foreground">
					{rule.jql}
				</p>
			)}
			{paused && (
				<p role="alert" className="text-xs text-amber-600 dark:text-amber-400">
					{paused}
				</p>
			)}
			{rule.error && (
				<p role="alert" className="text-xs text-destructive">
					{rule.error}
				</p>
			)}
			{mutation.error && (
				<p role="alert" className="text-xs text-destructive">
					{mutation.error.message}
				</p>
			)}
			{v2 && (
				<div className="flex flex-wrap gap-1">
					{(["runs", "preview", "run"] as const).map((name) => (
						<Button
							key={name}
							size="xs"
							variant={panel === name ? "secondary" : "ghost"}
							onClick={() =>
								name === "runs" && onRuns
									? runs()
									: setPanel(panel === name ? null : name)
							}
						>
							{name === "runs" ? (
								<>
									<Trans>Runs</Trans>
									{!!rule.attention && (
										<span className="ml-1 rounded-full bg-destructive px-1.5 text-[10px] text-destructive-foreground">
											{rule.attention}
										</span>
									)}
								</>
							) : name === "preview" ? (
								<Trans>Preview</Trans>
							) : (
								<Trans>Run now</Trans>
							)}
						</Button>
					))}
				</div>
			)}
			{panel === "runs" && (
				<ForkAutomationRuns
					ruleId={rule.id}
					emptyText={<Trans>No runs yet.</Trans>}
				/>
			)}
			{panel === "preview" && (
				<div className="space-y-1">
					{preview.isFetching && (
						<p className="text-xs text-muted-foreground">
							<Trans>Checking…</Trans>
						</p>
					)}
					{preview.error && (
						<p role="alert" className="text-xs text-destructive">
							{preview.error.message}
						</p>
					)}
					{preview.data?.length === 0 && (
						<p className="text-xs text-muted-foreground">
							<Trans>Nothing matches right now.</Trans>
						</p>
					)}
					{preview.data?.map((item) => (
						<div
							key={item.key}
							className="flex flex-wrap gap-2 border-t py-1.5 text-xs"
						>
							<span className="w-44 shrink-0 text-muted-foreground">
								{i18n._(PREVIEW_LABELS[item.status])}
							</span>
							<span className="min-w-32 flex-1 break-words">{item.title}</span>
							{rule.jiraStart && rule.connectionId && item.jiraKey && (
								<span className="text-muted-foreground">
									→{" "}
									<ForkAutomationStatus
										connectionId={rule.connectionId}
										start={rule.jiraStart}
										issueKey={item.jiraKey}
										statusId={item.jiraStatus}
									/>
								</span>
							)}
						</div>
					))}
				</div>
			)}
			{panel === "run" && (
				<div className="space-y-2">
					{kind === "jira" && (
						<Input
							aria-label={i18n._(msg({ message: "Issue key" }))}
							placeholder={EXAMPLE_ISSUE}
							value={taskKey}
							onChange={(e) => {
								mutation.reset();
								setTaskKey(e.target.value);
							}}
						/>
					)}
					<div className="flex gap-2">
						<Button
							size="xs"
							variant="outline"
							disabled={
								mutation.isPending || (kind === "jira" && !taskKey.trim())
							}
							onClick={() => mutation.mutate({ kind: "run", dryRun: true })}
						>
							<Trans>Show the prompt</Trans>
						</Button>
						<Button
							size="xs"
							disabled={
								mutation.isPending || (kind === "jira" && !taskKey.trim())
							}
							onClick={() => mutation.mutate({ kind: "run", dryRun: false })}
						>
							<Trans>Start a run</Trans>
						</Button>
					</div>
					{dryRun && rule.jiraStart && rule.connectionId && kind === "jira" && (
						<p className="text-xs">
							<Trans>Jira status on start</Trans> ·{" "}
							<ForkAutomationStatus
								connectionId={rule.connectionId}
								start={rule.jiraStart}
								issueKey={taskKey.toUpperCase().trim()}
								statusId={dryRun.jiraStatus}
							/>
						</p>
					)}
					{dryRun && (
						<pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-muted/40 p-2 text-[11px]">
							{dryRun.prompt}
						</pre>
					)}
				</div>
			)}
		</div>
	);
}
