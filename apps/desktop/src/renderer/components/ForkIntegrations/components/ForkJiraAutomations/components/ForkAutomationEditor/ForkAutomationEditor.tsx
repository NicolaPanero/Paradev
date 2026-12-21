import { Trans, useLingui } from "@lingui/react/macro";
import type { ForkJiraStart } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Input } from "@superset/ui/input";
import { Label } from "@superset/ui/label";
import { Textarea } from "@superset/ui/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useHostTagFolders } from "renderer/hooks/host-projects/useHostTagFolders";
import type { HostServiceClient } from "renderer/lib/host-service-client";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";
import {
	type ForkJiraTaskFilters,
	forkJiraQuery,
} from "../../../ForkJiraTasks/fork-jira-query";
import { useForkJiraBoardContext } from "../../../ForkJiraTasks/hooks/useForkJiraBoardContext";
import {
	FORK_AUTOMATION_SOURCES,
	FORK_AUTOMATION_TEMPLATES,
} from "../../utils/forkAutomationTemplates";
import { forkQueryProject } from "../../utils/forkQueryProject";
import {
	FORK_AUTOMATION_DEFAULT_OPTIONS,
	ForkAutomationOptions,
	type ForkAutomationOptionsValue,
} from "../ForkAutomationOptions";
import { ForkAutomationWorkflow } from "../ForkAutomationWorkflow";
import {
	type ForkJiraAgentChoice,
	ForkJiraAutomationAgent,
} from "../ForkJiraAutomationAgent";
import { ForkJiraAutomationFilters } from "../ForkJiraAutomationFilters";
import { ForkAutomationTags } from "./components/ForkAutomationTags";

export type ListedRule = Awaited<
	ReturnType<HostServiceClient["forkTasks"]["automationList"]["query"]>
>[number];

function initialOptions(rule?: ListedRule): ForkAutomationOptionsValue {
	if (!rule) return FORK_AUTOMATION_DEFAULT_OPTIONS;
	const config = (rule.options?.sourceConfig ?? {}) as {
		days?: number[];
		time?: string;
		timeZone?: string;
	};
	return {
		sourceKind: rule.options?.sourceKind ?? "jira",
		refire: rule.options?.refire ?? "never",
		verifyCommand: rule.options?.verifyCommand ?? "",
		retryLimit: rule.options?.retryLimit ?? 3,
		targetLimit: rule.options?.targetLimit ?? null,
		catchupMinutes: rule.options?.catchupMinutes ?? 120,
		days: config.days ?? FORK_AUTOMATION_DEFAULT_OPTIONS.days,
		time: config.time ?? FORK_AUTOMATION_DEFAULT_OPTIONS.time,
		timeZone: config.timeZone ?? FORK_AUTOMATION_DEFAULT_OPTIONS.timeZone,
	};
}
export function ForkAutomationEditor({
	connectionId,
	jql,
	initialFilters,
	rule,
	close,
	manage,
}: {
	connectionId: string;
	jql: string;
	initialFilters: ForkJiraTaskFilters;
	rule?: ListedRule;
	close: () => void;
	manage: (projectKey: string) => void;
}) {
	const { t, i18n } = useLingui();
	const { client, hostUrl, data } = useForkConnections();
	const cache = useQueryClient();
	const center = (data?.version ?? 0) >= 11;
	const v2 = (data?.version ?? 0) >= 9;
	const [start, setStart] = useState<ForkJiraStart>(
		rule?.jiraStart ?? "inherit",
	);
	const [workspaceTags, setWorkspaceTags] = useState<string[] | null>(
		rule?.workspaceTags ?? null,
	);
	const { workspaces } = useHostWorkspaces();
	const { tagFolders } = useHostTagFolders();
	const [options, setOptions] = useState(() => initialOptions(rule));
	const isJira = options.sourceKind === "jira";
	const sourceInfo = FORK_AUTOMATION_SOURCES.find(
		(source) => source.kind === options.sourceKind,
	);
	const [name, setName] = useState(rule?.name ?? "");
	const [projectId, setProjectId] = useState(rule?.projectId ?? "");
	const [query, setQuery] = useState(rule?.jql ?? jql);
	const [prompt, setPrompt] = useState(rule?.prompt ?? "");
	const [choice, setChoice] = useState<ForkJiraAgentChoice>({
		agent: rule?.agent ?? "",
		surface: rule?.launch?.surface === "terminal" ? "terminal" : "chat",
		model: rule?.launch?.model ?? undefined,
		effort: rule?.launch?.effort ?? undefined,
		accountSelection: rule?.launch?.accountSelection ?? undefined,
	});
	const [filters, setFilters] = useState<ForkJiraTaskFilters>({
		...initialFilters,
		forkJql: undefined,
	});
	const [advanced, setAdvanced] = useState(!!rule || !!initialFilters.forkJql);
	const launchSupported = (data?.version ?? 0) >= 6;
	const boardContext = useForkJiraBoardContext(
		isJira && !advanced ? connectionId : "",
		filters.forkJiraBoard,
		filters.forkJiraProject,
	);
	const jiraProjects = useQuery({
		queryKey: ["fork-integrations", hostUrl, "jira-projects", connectionId],
		queryFn: () => required(client).forkTasks.projects.query({ connectionId }),
		enabled: isJira && !advanced && !!client,
		retry: false,
	});
	const filtersUnavailable =
		jiraProjects.isFetching ||
		jiraProjects.isError ||
		boardContext.isFetching ||
		(!!filters.forkJiraBoard && !boardContext.data?.board?.filterId);
	const generatedQuery = forkJiraQuery({
		search: filters.search ?? "",
		scope: filters.forkScope ?? "mine",
		status: filters.forkStatus ?? "open",
		project: filters.forkJiraProject ?? "",
		jql: "",
		projectKeys: jiraProjects.data?.map((p) => p.key),
		sprint: filters.forkSprint,
		issueType: filters.forkIssueType,
		parent: filters.forkParent,
		boardFilter: boardContext.data?.board?.filterId ?? undefined,
	});
	const projects = useQuery({
		queryKey: ["fork-integrations", hostUrl, "automation-projects"],
		queryFn: () => required(client).project.list.query(),
		enabled: !!client,
		retry: false,
	});
	const mutation = useMutation({
		networkMode: "always",
		retry: false,
		mutationFn: async () => {
			const launch = launchSupported
				? {
						launch: {
							surface: choice.surface,
							model: choice.model,
							effort: choice.effort,
							accountSelection: choice.accountSelection,
						},
					}
				: {};
			const jqlValue = isJira ? (advanced ? query : generatedQuery) : "";
			const ruleOptions = {
				sourceKind: options.sourceKind,
				...(isJira && center ? { jiraStart: start } : {}),
				...(center ? { workspaceTags } : {}),
				...(options.sourceKind === "schedule"
					? {
							schedule: {
								days: options.days,
								time: options.time,
								timeZone: options.timeZone,
							},
						}
					: {}),
				refire: options.refire,
				catchupMinutes: options.catchupMinutes,
				verifyCommand: options.verifyCommand.trim() || null,
				retryLimit: options.retryLimit,
				targetLimit: options.targetLimit,
			};
			if (rule)
				return required(client).forkTasks.automationUpdate.mutate({
					id: rule.id,
					projectId,
					name,
					jql: jqlValue,
					agent: choice.agent,
					prompt,
					...launch,
					options: ruleOptions,
				});
			return required(client).forkTasks.automationCreate.mutate({
				connectionId,
				projectId,
				name,
				jql: jqlValue,
				agent: choice.agent,
				...launch,
				prompt,
				...(v2 ? { options: ruleOptions } : {}),
			});
		},
		onSuccess: () => {
			close();
			void cache.invalidateQueries({
				queryKey: ["fork-integrations", hostUrl, "automation-preview"],
			});
			void cache.invalidateQueries({
				queryKey: ["fork-integrations", hostUrl, "automations"],
			});
		},
	});
	const applyTemplate = (templateId: string) => {
		const template = FORK_AUTOMATION_TEMPLATES.find(
			(tp) => tp.id === templateId,
		);
		if (!template) return;
		setStart(template.id === "jira-triage" ? "keep" : "inherit");
		setName(i18n._(template.name));
		setPrompt(template.prompt);
		setOptions((current) => ({
			...current,
			sourceKind: template.sourceKind,
			retryLimit: template.retryLimit,
			targetLimit: template.targetLimit,
		}));
	};

	const workflowProject =
		typeof start === "object"
			? start.projectKey
			: advanced
				? forkQueryProject(query)
				: (filters.forkJiraProject ?? "");
	return (
		<form
			className="space-y-3"
			onSubmit={(event) => {
				event.preventDefault();
				mutation.mutate();
			}}
		>
			<div className="flex items-center gap-2">
				<h3 className="flex-1 text-sm font-medium">
					{rule ? (
						<Trans>Edit automation</Trans>
					) : (
						<Trans>New automation</Trans>
					)}
				</h3>

				<Button
					type="button"
					size="xs"
					variant="ghost"
					disabled={mutation.isPending}
					onClick={close}
				>
					<Trans>Cancel</Trans>
				</Button>
			</div>
			{v2 && (
				<>
					{!rule && (
						<>
							<Label htmlFor="fork-automation-template">
								<Trans>Start from a template</Trans>
							</Label>
							<select
								id="fork-automation-template"
								className="h-9 w-full rounded-md border bg-background px-2 text-sm"
								value=""
								onChange={(e) => applyTemplate(e.target.value)}
							>
								<option value="">{t({ message: "Empty" })}</option>
								{FORK_AUTOMATION_TEMPLATES.map((template) => (
									<option key={template.id} value={template.id}>
										{i18n._(template.name)} · {i18n._(template.description)}
									</option>
								))}
							</select>
						</>
					)}
					<Label htmlFor="fork-automation-source">
						<Trans>When</Trans>
					</Label>
					<select
						id="fork-automation-source"
						className="h-9 w-full rounded-md border bg-background px-2 text-sm"
						value={options.sourceKind}
						onChange={(e) =>
							setOptions((current) => ({
								...current,
								sourceKind:
									FORK_AUTOMATION_SOURCES.find(
										(source) => source.kind === e.target.value,
									)?.kind ?? "jira",
							}))
						}
					>
						{FORK_AUTOMATION_SOURCES.map((source) => (
							<option key={source.kind} value={source.kind}>
								{i18n._(source.label)}
							</option>
						))}
					</select>
					{sourceInfo && (
						<p className="text-xs text-muted-foreground">
							{i18n._(sourceInfo.description)}
						</p>
					)}
				</>
			)}
			<Label htmlFor="jira-rule-name">
				<Trans>Name</Trans>
			</Label>
			<Input
				id="jira-rule-name"
				required
				value={name}
				onChange={(e) => setName(e.target.value)}
			/>
			{isJira && (
				<>
					<div className="flex gap-2">
						<Button
							type="button"
							size="sm"
							variant={!advanced ? "secondary" : "ghost"}
							aria-pressed={!advanced}
							onClick={() => setAdvanced(false)}
						>
							<Trans>Filters</Trans>
						</Button>
						<Button
							type="button"
							size="sm"
							variant={advanced ? "secondary" : "ghost"}
							aria-pressed={advanced}
							disabled={!advanced && filtersUnavailable}
							onClick={() => {
								if (!advanced) setQuery(generatedQuery);
								setAdvanced(true);
							}}
						>
							JQL
						</Button>
					</div>
					{advanced ? (
						<>
							<Label htmlFor="jira-rule-query">JQL</Label>
							<Textarea
								id="jira-rule-query"
								required
								value={query}
								onChange={(e) => setQuery(e.target.value)}
							/>
						</>
					) : (
						<ForkJiraAutomationFilters
							filters={filters}
							update={(patch) =>
								setFilters((current) => ({ ...current, ...patch }))
							}
							projects={jiraProjects.data ?? []}
							context={boardContext}
						/>
					)}
					{!advanced && (
						<p className="break-all font-mono text-xs text-muted-foreground">
							{generatedQuery}
						</p>
					)}
				</>
			)}

			<div className="space-y-2 border-t pt-4">
				<h4 className="text-sm font-semibold">
					<Trans>Workspace</Trans>
				</h4>
				<Label htmlFor="jira-rule-project">
					<Trans>Project</Trans>
				</Label>
				<select
					id="jira-rule-project"
					required
					className="h-9 w-full rounded-md border bg-background px-2 text-sm"
					value={projectId}
					onChange={(e) => setProjectId(e.target.value)}
				>
					<option value="" />
					{projects.data?.map((project) => (
						<option key={project.id} value={project.id}>
							{project.name}
						</option>
					))}
				</select>
				{center &&
					(options.sourceKind === "jira" ||
						options.sourceKind === "schedule") && (
						<ForkAutomationTags
							sourceKind={options.sourceKind}
							value={workspaceTags}
							onChange={setWorkspaceTags}
							suggestions={workspaces
								.filter((w) => w.projectId === projectId)
								.flatMap((w) => w.tags ?? [])}
							names={
								new Map(
									tagFolders
										.filter((f) => f.scope === projectId)
										.map((f) => [f.tag, f.displayName ?? f.tag]),
								)
							}
						/>
					)}
			</div>
			<div className="space-y-2">
				<h4 className="text-sm font-semibold">
					<Trans>Agent</Trans>
				</h4>
				<ForkJiraAutomationAgent
					value={choice}
					onChange={setChoice}
					supported={launchSupported}
					projectId={projectId || undefined}
				/>
			</div>
			<Label htmlFor="jira-rule-prompt">
				<Trans>Instructions</Trans>
			</Label>
			<Textarea
				className="min-h-32 resize-y bg-background"
				id="jira-rule-prompt"
				required
				value={prompt}
				onChange={(e) => setPrompt(e.target.value)}
				placeholder={t({ message: "Describe what the agent should do" })}
			/>
			{isJira && center && (
				<ForkAutomationWorkflow
					connectionId={connectionId}
					project={workflowProject}
					start={start}
					onChange={setStart}
					manage={() => manage(workflowProject)}
				/>
			)}
			{v2 && (
				<details open={options.sourceKind === "schedule" || undefined}>
					<summary className="cursor-pointer py-1 text-sm font-medium">
						<Trans>Advanced</Trans>
					</summary>
					<ForkAutomationOptions
						value={options}
						onChange={(patch) =>
							setOptions((current) => ({ ...current, ...patch }))
						}
					/>
				</details>
			)}
			{(mutation.error ||
				projects.error ||
				(isJira && !advanced && jiraProjects.error)) && (
				<p role="alert" className="text-sm text-destructive">
					{(mutation.error ?? projects.error ?? jiraProjects.error)?.message}
				</p>
			)}
			<div className="sticky bottom-0 flex justify-end border-t bg-background py-3">
				<Button
					type="submit"
					disabled={
						!choice.agent ||
						(isJira &&
							typeof start === "object" &&
							(!start.projectKey || !start.statusId)) ||
						!projectId ||
						mutation.isPending ||
						(isJira && !advanced && filtersUnavailable)
					}
				>
					<Trans>Save</Trans>
				</Button>
			</div>
		</form>
	);
}
