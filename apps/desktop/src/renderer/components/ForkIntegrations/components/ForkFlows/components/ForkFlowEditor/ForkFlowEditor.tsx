import { Trans, useLingui } from "@lingui/react/macro";
import type { ForkProviderId } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@superset/ui/dialog";
import { Textarea } from "@superset/ui/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useCallback, useId, useState } from "react";
import { useForkBots } from "../../../../hooks/useForkBots";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";
import { ForkJiraStatusMapping } from "../../../ForkConnectionCard/components/ForkJiraStatusMapping";
import type { ForkJiraTaskFilters } from "../../../ForkJiraTasks/fork-jira-query";
import { ForkTicketTarget } from "../../../ForkTicketTarget";
import { useForkFlowAgents } from "../../hooks/useForkFlowAgents";
import { useForkFlowLanguage } from "../../hooks/useForkFlowLanguage";
import type { ForkListedRule } from "../../types";
import {
	FORK_AUTOMATION_SOURCES,
	type ForkAutomationSourceKind,
} from "../../utils/forkAutomationTemplates";
import {
	FORK_FLOW_STARTS,
	type ForkFlowDraft,
	forkDraftOfRule,
	forkFlowGap,
	forkFlowName,
	forkFlowRequest,
	forkFlowUsesTicket,
	forkNewDraft,
	forkReviewerFor,
	forkWithBot,
	forkWithSteps,
} from "../../utils/forkFlowDraft";
import { forkFlowErrorText } from "../../utils/forkFlowErrorText";
import { forkQueryProject } from "../../utils/forkQueryProject";
import { ForkAutomationWorkflow } from "../ForkAutomationWorkflow";
import { ForkField } from "./components/ForkField";
import { ForkFlowAutonomy } from "./components/ForkFlowAutonomy";
import { ForkFlowCustomize } from "./components/ForkFlowCustomize";
import { ForkFlowHandler } from "./components/ForkFlowHandler";
import { ForkFlowSource } from "./components/ForkFlowSource";
import { ForkFlowStarts } from "./components/ForkFlowStarts";
import { FORK_FLOW_GAPS, FORK_SELECT } from "./constants";

/** Where the user came from, when that already says what starts the flow. */
export interface ForkFlowOrigin {
	kind: ForkAutomationSourceKind;
	connectionId?: string;
	jql?: string;
	filters?: ForkJiraTaskFilters;
}

/** Creates or changes a flow: where it starts, the project, how much it does. */
export function ForkFlowEditor({
	rule,
	origin,
	botId = null,
	onClose,
	onSaved,
}: {
	rule?: ForkListedRule;
	origin?: ForkFlowOrigin;
	/** The bot that a new automation wakes up, when the user comes from its page. */
	botId?: string | null;
	onClose: () => void;
	onSaved: (id: string, kind: ForkAutomationSourceKind) => void;
}) {
	const { t, i18n } = useLingui();
	const id = useId();
	const { client, hostUrl, connections } = useForkConnections();
	const cache = useQueryClient();
	const { agents, preferred } = useForkFlowAgents();
	const language = useForkFlowLanguage();
	const bots = useForkBots().data ?? [];
	const accountsOf = (provider: ForkProviderId) =>
		connections.filter((item) => item.provider === provider && item.enabled);
	const hasJira = accountsOf("jira").length > 0;
	const start = (kind: ForkAutomationSourceKind, projectId = "") =>
		forkNewDraft(kind, {
			hasJira,
			projectId,
			botId,
			...(origin?.kind === kind
				? { connectionId: origin.connectionId ?? "", jql: origin.jql ?? "" }
				: {}),
		});
	const [saved, setSaved] = useState<ForkFlowDraft | null>(() =>
		rule ? forkDraftOfRule(rule) : origin ? start(origin.kind) : null,
	);
	const [ruleId, setRuleId] = useState(rule?.id);
	const [workflow, setWorkflow] = useState<string | null>(null);
	const change = useCallback(
		(patch: Partial<ForkFlowDraft>) =>
			setSaved((current) => current && { ...current, ...patch }),
		[],
	);
	const projects = useQuery({
		queryKey: ["fork-integrations", hostUrl, "automation-projects"],
		queryFn: () => required(client).project.list.query(),
		enabled: !!client,
		retry: false,
	});
	const kind = saved?.kind;
	const accounts = kind === "sentry" || kind === "jira" ? accountsOf(kind) : [];
	const [onlyProject, ...moreProjects] = projects.data ?? [];
	const bot = bots.find((item) => item.id === saved?.botId);
	const inProject = kind === "pr_comments" || kind === "ci_failure";
	const ofBot =
		bot && !inProject ? (bot.projectIds[0] ?? onlyProject?.id) : undefined;
	const author = bot?.agent.agent ?? (saved?.agent.agent || preferred);
	const draft: ForkFlowDraft | null = saved && {
		...saved,
		botId: saved.botId === null ? null : (bot?.id ?? ""),
		steps: saved.botId === null ? saved.steps : null,
		connectionId: accounts.some((item) => item.id === saved.connectionId)
			? saved.connectionId
			: saved.connectionId
				? ""
				: ((accounts.find((item) => item.isDefault) ?? accounts[0])?.id ?? ""),
		projectId:
			saved.projectId ||
			ofBot ||
			(onlyProject && moreProjects.length === 0 ? onlyProject.id : ""),
		agent: { ...saved.agent, agent: author },
		reviewAgent:
			saved.reviewAgent === undefined
				? forkReviewerFor(agents, author)
				: saved.reviewAgent,
	};
	const source = FORK_AUTOMATION_SOURCES.find((item) => item.kind === kind);
	const name = draft
		? forkFlowName(draft, {
				source:
					kind === "sentry"
						? "Sentry"
						: kind === "jira"
							? "Jira"
							: source
								? i18n._(source.label)
								: "",
				project:
					projects.data?.find((project) => project.id === draft.projectId)
						?.name ?? "",
			})
		: "";
	const save = useMutation({
		networkMode: "always",
		retry: false,
		mutationFn: async (turnOn: boolean) => {
			const api = required(client).forkTasks;
			const request = forkFlowRequest(required(draft), { name, language });
			let target = ruleId;
			if (target) await api.automationUpdate.mutate({ id: target, ...request });
			else {
				target = (await api.automationCreate.mutate(request)).id;
				setRuleId(target);
			}
			if (turnOn)
				await api.automationEnable.mutate({ id: target, enabled: true });
			return target;
		},
		onSuccess: (target) => onSaved(target, required(kind)),
		onSettled: () =>
			Promise.all(
				["automations", "automation-preview", "flow-runs"].map((resource) =>
					cache.invalidateQueries({
						queryKey: ["fork-integrations", hostUrl, resource],
					}),
				),
			),
	});
	const gap = draft && forkFlowGap(draft);
	const canFlow = !!kind && FORK_FLOW_STARTS.includes(kind);
	const forBot = !!draft && draft.botId !== null;
	const usesTicket = !!draft && forkFlowUsesTicket(draft);
	const jira =
		kind === "jira"
			? {
					connectionId: draft?.connectionId ?? "",
					project: forkQueryProject(draft?.jql ?? ""),
				}
			: usesTicket && draft.ticket
				? {
						connectionId: draft.ticket.connectionId,
						project: draft.ticket.projectKey,
					}
				: null;
	const startsOff = !rule && kind !== "manual";
	return (
		<>
			<form
				className="space-y-8"
				onSubmit={(event) => {
					event.preventDefault();
					if (draft && !gap) save.mutate(startsOff);
				}}
			>
				{!rule && (
					<ForkFlowStarts
						value={kind ?? null}
						onChange={(next) => setSaved(start(next, saved?.projectId))}
					/>
				)}
				{draft && (
					<>
						{kind !== "manual" && canFlow && (
							<section className="space-y-3">
								<h3 className="text-sm font-semibold">
									{kind === "sentry" ? (
										<Trans>Which errors?</Trans>
									) : (
										<Trans>Which issues?</Trans>
									)}
								</h3>
								<ForkFlowSource
									draft={draft}
									accounts={accounts}
									filters={origin?.filters}
									onChange={change}
								/>
							</section>
						)}
						{kind === "schedule" && (
							<ForkFlowSource draft={draft} accounts={[]} onChange={change} />
						)}
						{(bots.length > 0 || forBot) && (
							<ForkFlowHandler
								bots={bots}
								value={draft.botId}
								onChange={(next) =>
									setSaved((current) => current && forkWithBot(current, next))
								}
							/>
						)}
						{(!forBot || inProject || !draft.projectId) && (
							<ForkField
								id={`${id}-project`}
								label={<Trans>Project</Trans>}
								hint={
									!forBot && (
										<Trans>Each problem gets its own workspace here.</Trans>
									)
								}
							>
								<select
									id={`${id}-project`}
									required
									className={FORK_SELECT}
									value={draft.projectId}
									onChange={(event) =>
										change({ projectId: event.target.value })
									}
								>
									<option value="">{t({ message: "Select a project" })}</option>
									{projects.data?.map((project) => (
										<option key={project.id} value={project.id}>
											{project.name}
										</option>
									))}
								</select>
							</ForkField>
						)}
						{canFlow && !forBot && (
							<ForkFlowAutonomy
								steps={draft.steps}
								hasTicket={kind !== "jira" && hasJira}
								onChange={(steps) =>
									setSaved(
										(current) => current && forkWithSteps(current, steps),
									)
								}
							/>
						)}
						{usesTicket && (
							<section className="space-y-3">
								<h3 className="text-sm font-semibold">
									<Trans>Where does it create the tickets?</Trans>
								</h3>
								<ForkTicketTarget
									value={draft.ticket}
									onChange={(ticket) => change({ ticket })}
								/>
							</section>
						)}
						{!draft.steps && (
							<ForkField
								id={`${id}-prompt`}
								label={<Trans>Instructions</Trans>}
								hint={
									forBot ? (
										<Trans>
											The bot reads them with each event, after its role.
										</Trans>
									) : (
										<Trans>Paradev adds the event that started the run.</Trans>
									)
								}
							>
								<Textarea
									id={`${id}-prompt`}
									required
									className="min-h-32 resize-y"
									placeholder={t({
										message: "Describe what the agent should do",
									})}
									value={draft.prompt}
									onChange={(event) => change({ prompt: event.target.value })}
								/>
							</ForkField>
						)}
						<details className="group/customize rounded-xl border border-border/70">
							<summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-medium">
								<ChevronRight
									className="size-4 text-muted-foreground group-open/customize:rotate-90"
									aria-hidden
								/>
								<Trans>Customize</Trans>
								<span className="min-w-0 truncate text-xs font-normal text-muted-foreground">
									{forBot ? (
										<Trans>Name and limits</Trans>
									) : (
										<Trans>Agents, instructions, checks, folder</Trans>
									)}
								</span>
							</summary>
							<div className="border-t border-border/60 p-4">
								<ForkFlowCustomize
									draft={draft}
									name={name}
									others={
										forkReviewerFor(agents, author) ?? { agent: preferred }
									}
									onChange={change}
									status={
										!forBot &&
										jira?.connectionId && (
											<ForkAutomationWorkflow
												connectionId={jira.connectionId}
												project={jira.project}
												start={draft.jiraStart}
												onChange={(jiraStart) => change({ jiraStart })}
												manage={() => setWorkflow(jira.project)}
											/>
										)
									}
								/>
							</div>
						</details>
					</>
				)}
				<footer className="sticky bottom-0 -mx-1 space-y-3 border-t bg-background px-1 py-4">
					{draft?.steps && !gap && (
						<p className="text-xs leading-relaxed text-muted-foreground">
							<Trans>
								The steps set to “By itself” run without asking you, also when
								they create a ticket, change its status, push a branch or open a
								pull request. The merge is always yours.
							</Trans>
						</p>
					)}
					{(save.error ?? projects.error) && (
						<p role="alert" className="text-sm text-destructive">
							{forkFlowErrorText((save.error ?? projects.error)?.message ?? "")}
						</p>
					)}
					<div className="flex flex-wrap items-center justify-end gap-2">
						{gap && (
							<p className="mr-auto text-xs text-muted-foreground">
								{i18n._(FORK_FLOW_GAPS[gap])}
							</p>
						)}
						<Button
							type="button"
							variant="ghost"
							disabled={save.isPending}
							onClick={onClose}
						>
							<Trans>Cancel</Trans>
						</Button>
						{draft && startsOff && (
							<Button
								type="button"
								variant="outline"
								disabled={!!gap || save.isPending}
								onClick={() => save.mutate(false)}
							>
								<Trans>Save</Trans>
							</Button>
						)}
						{draft && (
							<Button type="submit" disabled={!!gap || save.isPending}>
								{startsOff ? (
									<Trans>Save and turn on</Trans>
								) : (
									<Trans>Save</Trans>
								)}
							</Button>
						)}
					</div>
				</footer>
			</form>
			<Dialog
				open={workflow !== null}
				onOpenChange={(open) => !open && setWorkflow(null)}
			>
				<DialogContent className="max-h-[85vh] overflow-y-auto p-0 sm:max-w-2xl">
					<DialogHeader className="px-5 pt-5">
						<DialogTitle>
							<Trans>Jira statuses</Trans>
						</DialogTitle>
					</DialogHeader>
					{workflow !== null && jira && (
						<ForkJiraStatusMapping
							embedded
							connectionId={jira.connectionId}
							initialProject={workflow}
						/>
					)}
				</DialogContent>
			</Dialog>
		</>
	);
}
