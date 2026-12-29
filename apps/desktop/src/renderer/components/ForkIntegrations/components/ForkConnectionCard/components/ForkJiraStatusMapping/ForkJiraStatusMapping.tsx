import { Trans, useLingui } from "@lingui/react/macro";
import { errorMessage } from "@superset/i18n/errors";
import {
	FORK_JIRA_KEEP,
	type ForkJiraWorkflow,
} from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Label } from "@superset/ui/label";
import { toast } from "@superset/ui/sonner";
import { cn } from "@superset/ui/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	ArrowDown,
	Check,
	CheckCircle2,
	CircleAlert,
	CircleDashed,
	GitBranch,
	GitMerge,
	GitPullRequest,
	Link,
	Loader2,
	Play,
	Zap,
} from "lucide-react";
import { useId, useState } from "react";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";
import { ForkJiraProjectPicker } from "../ForkJiraProjectPicker";
import { ForkJiraSettingsPanel } from "../ForkJiraSettingsPanel";

import { ForkJiraWorkflowStep } from "./components/ForkJiraWorkflowStep";

export function ForkJiraStatusMapping({
	connectionId,
	embedded = false,
	initialProject = "",
}: {
	connectionId: string;
	embedded?: boolean;
	initialProject?: string;
}) {
	const { t } = useLingui();
	const { client, hostUrl } = useForkConnections();
	const id = useId();
	const [open, setOpen] = useState(embedded);
	const [projectKey, setProjectKey] = useState(initialProject);
	const [draft, setDraft] = useState<ForkJiraWorkflow | null>(null);
	const dirty = !!draft;
	const cache = useQueryClient();
	const target = { connectionId, projectKey };
	const statuses = useQuery({
		queryKey: ["fork-integrations", hostUrl, "jira-statuses", target],
		queryFn: () => required(client).forkTasks.projectStatuses.query(target),
		enabled: !!client && open && !!projectKey,
		staleTime: 300_000,
		retry: false,
	});
	const mapping = useQuery({
		queryKey: [
			"fork-integrations",
			hostUrl,
			embedded ? "jira-workflow" : "jira-status-mapping",
			target,
		],
		queryFn: async (): Promise<ForkJiraWorkflow> => {
			const tasks = required(client).forkTasks;
			if (embedded) return tasks.workflow.query(target);
			const old = await tasks.statusMapping.query(target);
			return {
				progress: old?.progressStatusId ?? null,
				review: old?.reviewStatusId ?? null,
				link: null,
				automation: null,
				merge: null,
			};
		},
		enabled: !!client && open && !!projectKey,
		refetchOnWindowFocus: false,
		retry: false,
	});
	const values = draft ?? mapping.data;
	const configured =
		values &&
		(embedded
			? values.link !== FORK_JIRA_KEEP ||
				values.merge !== FORK_JIRA_KEEP ||
				values.progress !== null ||
				values.review !== null ||
				values.automation !== null
			: !!(values.progress || values.review));
	const save = useMutation({
		mutationFn: async () => {
			if (!draft) return;
			const api = required(client).forkTasks;
			if (embedded) await api.setWorkflow.mutate({ ...target, ...draft });
			else
				await api.setStatusMapping.mutate({
					...target,
					progressStatusId: draft.progress,
					reviewStatusId: draft.review,
				});
		},
		onSuccess: async () => {
			await mapping.refetch();
			setDraft(null);
			void cache.invalidateQueries({
				queryKey: ["fork-integrations", hostUrl, "automation-preview"],
			});
			toast.success(t({ message: "Saved" }));
		},
	});
	const disabled =
		mapping.isPending ||
		statuses.isPending ||
		mapping.isError ||
		statuses.isError ||
		save.isPending;
	const inProgress = (
		<Trans>Automatic selects an available in-progress status.</Trans>
	);
	const steps = [
		{
			key: "progress",
			title: embedded ? (
				<Trans>Workspace created manually</Trans>
			) : (
				<Trans>Work started</Trans>
			),
			icon: Play,
			help: inProgress,
		},
		{
			key: "link",
			title: <Trans>Existing workspace linked</Trans>,
			icon: Link,
			help: inProgress,
		},
		{
			key: "automation",
			title: <Trans>Automation started</Trans>,
			icon: Zap,
			help: inProgress,
		},
		{
			key: "review",
			title: <Trans>Pull request opened</Trans>,
			icon: GitPullRequest,
			help: (
				<Trans>
					Automatic looks for an available status with “review” in its name.
				</Trans>
			),
		},
		{
			key: "merge",
			title: <Trans>Pull request merged</Trans>,
			icon: GitMerge,
			help: <Trans>Automatic selects an available done status.</Trans>,
		},
	] as const;
	const close = (next: boolean) => {
		if (save.isPending) return;
		setOpen(next);
		if (!next) {
			setProjectKey("");
			setDraft(null);
			save.reset();
		}
	};
	const content = (
		<>
			<div className="space-y-5 p-4 @min-[640px]/jira-settings:p-5">
				<div className="min-w-0 space-y-3">
					<div className="space-y-1.5">
						<Label htmlFor={`${id}-project`} className="text-sm font-medium">
							<Trans>Jira project</Trans>
						</Label>
						<p className="text-xs leading-relaxed text-muted-foreground">
							<Trans>Choose a project, then choose where its tasks move.</Trans>
						</p>
					</div>
					<ForkJiraProjectPicker
						id={`${id}-project`}
						connectionId={connectionId}
						value={projectKey}
						disabled={save.isPending || (embedded && dirty)}
						onChange={(value) => {
							if (value === projectKey) return;
							setProjectKey(value);
							setDraft(null);
							save.reset();
						}}
					/>
				</div>
				{projectKey ? (
					<div className="divide-y overflow-hidden rounded-xl border">
						{steps.map(
							(step) =>
								(embedded ||
									step.key === "progress" ||
									step.key === "review") && (
									<ForkJiraWorkflowStep
										key={step.key}
										id={`${id}-${step.key}`}
										title={step.title}
										icon={step.icon}
										value={values?.[step.key] ?? ""}
										onChange={(value) => {
											if (values)
												setDraft({ ...values, [step.key]: value || null });
										}}
										statuses={statuses.data ?? []}
										disabled={disabled}
										loading={mapping.isPending || statuses.isPending}
										automaticHelp={step.help}
										allowKeep={embedded}
									/>
								),
						)}
					</div>
				) : (
					<div className="flex items-start gap-3 rounded-xl border border-dashed border-border bg-background p-4 text-foreground">
						<ArrowDown
							className="mt-0.5 size-4 shrink-0 text-primary"
							aria-hidden
						/>
						<p className="text-xs leading-relaxed text-muted-foreground">
							<Trans>Select a project to configure its workflow.</Trans>
						</p>
					</div>
				)}
				{(statuses.error || mapping.error || save.error) && (
					<div className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
						<p
							role="alert"
							className="text-xs leading-relaxed text-destructive [overflow-wrap:anywhere]"
						>
							{errorMessage(statuses.error ?? mapping.error ?? save.error)}
						</p>
						{(statuses.error || mapping.error) && (
							<Button
								type="button"
								size="sm"
								variant="outline"
								onClick={() => {
									void statuses.refetch();
									void mapping.refetch();
								}}
							>
								<Trans>Retry</Trans>
							</Button>
						)}
					</div>
				)}
			</div>
			{projectKey && (
				<div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-background px-4 py-3 @min-[640px]/jira-settings:px-5">
					<output
						className={cn(
							"flex min-w-0 items-center gap-2 text-xs",
							dirty ? "text-warning" : "text-muted-foreground",
						)}
					>
						{dirty ? (
							<CircleAlert className="size-3.5 shrink-0" aria-hidden />
						) : configured ? (
							<CheckCircle2
								className="size-3.5 shrink-0 text-success"
								aria-hidden
							/>
						) : (
							<CircleDashed className="size-3.5 shrink-0" aria-hidden />
						)}
						{dirty ? (
							<Trans>Unsaved changes</Trans>
						) : configured ? (
							<Trans>Saved</Trans>
						) : embedded ? (
							<Trans>Default</Trans>
						) : (
							<Trans>Automatic</Trans>
						)}
					</output>
					<div className="ml-auto flex gap-2">
						<Button
							type="button"
							size="sm"
							variant="ghost"
							disabled={save.isPending || (embedded && !dirty)}
							onClick={() => (embedded ? setDraft(null) : close(false))}
						>
							{embedded ? <Trans>Cancel</Trans> : <Trans>Close</Trans>}
						</Button>
						<Button
							type="button"
							size="sm"
							disabled={disabled || !dirty}
							onClick={() => save.mutate()}
						>
							{save.isPending ? (
								<span className="animate-spin">
									<Loader2 className="size-3.5" aria-hidden />
								</span>
							) : (
								<Check className="size-3.5" aria-hidden />
							)}
							{save.isPending ? <Trans>Saving…</Trans> : <Trans>Save</Trans>}
						</Button>
					</div>
				</div>
			)}
		</>
	);
	if (embedded)
		return <section className="@container/jira-settings">{content}</section>;
	return (
		<ForkJiraSettingsPanel
			icon={GitBranch}
			title={<Trans>Workflow statuses</Trans>}
			description={
				<Trans>Update Jira when work starts or a pull request opens.</Trans>
			}
			open={open}
			onOpenChange={close}
		>
			{content}
		</ForkJiraSettingsPanel>
	);
}
