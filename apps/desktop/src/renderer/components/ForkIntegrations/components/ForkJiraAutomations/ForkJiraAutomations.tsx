import { Trans, useLingui } from "@lingui/react/macro";
import { formatNumber } from "@superset/i18n/format";
import { Button } from "@superset/ui/button";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@superset/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@superset/ui/tabs";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Plus, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { LuZap } from "react-icons/lu";
import { useForkConnections } from "../../hooks/useForkConnections";
import { required } from "../../utils/required";
import { ForkJiraStatusMapping } from "../ForkConnectionCard/components/ForkJiraStatusMapping";
import type { ForkJiraTaskFilters } from "../ForkJiraTasks/fork-jira-query";
import {
	ForkAutomationEditor,
	type ListedRule,
} from "./components/ForkAutomationEditor";
import { ForkAutomationLimits } from "./components/ForkAutomationLimits";
import { ForkAutomationRuleCard } from "./components/ForkAutomationRuleCard";
import { ForkRunHistory } from "./components/ForkRunHistory";
import { forkQueryProject } from "./utils/forkQueryProject";

export function ForkJiraAutomations({
	connectionId,
	jql,
	initialFilters,
	fromSettings = false,
}: {
	connectionId: string;
	jql: string;
	initialFilters: ForkJiraTaskFilters;
	fromSettings?: boolean;
}) {
	const { t } = useLingui();
	const { client, hostUrl, data } = useForkConnections();

	const [open, setOpen] = useState(false);
	const v2 = (data?.version ?? 0) >= 9;
	const center = (data?.version ?? 0) >= 11;
	const [tab, setTab] = useState("rules");
	const [editor, setEditor] = useState<ListedRule | "new" | null>(null);
	const [workflowProject, setWorkflowProject] = useState("");
	const [runRule, setRunRule] = useState("");
	const rules = useQuery({
		queryKey: ["fork-integrations", hostUrl, "automations", connectionId],
		queryFn: () =>
			required(client).forkTasks.automationList.query({ connectionId }),
		enabled: (open || fromSettings) && !!client,
		retry: false,
		networkMode: "always",
		refetchInterval: open ? 15000 : false,
	});

	if ((data?.version ?? 0) < 4 || !connectionId) return null;
	const list = rules.data ?? [];
	const running = list.reduce((sum, r) => sum + (r.running ?? 0), 0);
	const queued = list.reduce((sum, r) => sum + (r.queued ?? 0), 0);
	return (
		<>
			<Button
				size="sm"
				variant={fromSettings ? "outline" : "ghost"}
				className={
					fromSettings
						? "mt-4 h-auto w-full justify-start gap-2 p-3"
						: "h-8 gap-1.5 px-2 text-xs"
				}
				title={t({ message: "Automations" })}
				aria-label={
					fromSettings
						? t({ message: "Automations & workflows" })
						: t({ message: "Automations" })
				}
				onClick={() => {
					setEditor(null);
					setWorkflowProject(
						initialFilters.forkJiraProject || forkQueryProject(jql),
					);
					setRunRule("");
					setTab("rules");
					setOpen(true);
				}}
			>
				<LuZap className="size-3.5" />
				{fromSettings ? (
					<>
						<span className="min-w-0 whitespace-normal text-left">
							<Trans>Automations & workflows</Trans>
						</span>
						<span className="ml-auto text-xs text-muted-foreground">
							{rules.isSuccess && (
								<>
									<Trans>Active</Trans>{" "}
									{formatNumber(
										list.filter((r) => r.enabled && !r.options?.pausedReason)
											.length,
									)}
								</>
							)}
						</span>
						<ChevronRight className="size-4" />
					</>
				) : (
					<span className="hidden @3xl:inline">
						<Trans>Automations</Trans>
					</span>
				)}
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="flex h-[min(85vh,720px)] max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
					<DialogHeader className="px-5 pt-5 pr-12">
						<DialogTitle>
							<Trans>Automations</Trans>
						</DialogTitle>
					</DialogHeader>
					<Tabs
						value={tab}
						onValueChange={(next) => {
							setRunRule("");
							setTab(next);
						}}
						className="min-h-0 flex-1 gap-0"
					>
						<div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3">
							{center && (
								<TabsList
									className="max-w-full [&>button]:h-auto [&>button]:whitespace-normal"
									aria-label={t({ message: "Automations" })}
								>
									<TabsTrigger value="rules">
										<Trans>Rules</Trans>
									</TabsTrigger>
									<TabsTrigger value="runs">
										<Trans>Runs</Trans>
									</TabsTrigger>
									<TabsTrigger value="workflows">
										<Trans>Workflows</Trans>
									</TabsTrigger>
								</TabsList>
							)}
							{tab === "rules" && !editor && (
								<Button size="sm" onClick={() => setEditor("new")}>
									<Plus className="size-4" />
									<Trans>New automation</Trans>
								</Button>
							)}
						</div>
						{rules.error && (
							<p role="alert" className="px-5 pt-3 text-sm text-destructive">
								{rules.error.message}
							</p>
						)}
						<TabsContent
							value="rules"
							forceMount={editor ? true : undefined}
							key={editor ? "editing" : "list"}
							className="min-h-0 overflow-y-auto px-5 pt-4 data-[state=inactive]:hidden"
						>
							{editor ? (
								<ForkAutomationEditor
									connectionId={connectionId}
									jql={jql}
									initialFilters={initialFilters}
									rule={editor === "new" ? undefined : editor}
									close={() => setEditor(null)}
									manage={(key) => {
										setWorkflowProject(key);
										setTab("workflows");
									}}
								/>
							) : (
								<div className="space-y-4 pb-5">
									<p className="text-xs leading-relaxed text-muted-foreground">
										<Trans>
											These automations run on this computer, not in the cloud.
											The host checks every minute. Enabling a rule records what
											already matches; only later matches start an agent. Rules
											are saved paused.
										</Trans>
									</p>
									{rules.isPending && (
										<p className="text-sm text-muted-foreground">
											<Trans>Loading...</Trans>
										</p>
									)}
									{rules.isSuccess && list.length === 0 && (
										<div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
											<Trans>No automations yet.</Trans>
										</div>
									)}
									{list.map((rule) => (
										<ForkAutomationRuleCard
											key={rule.id}
											rule={rule}
											onEdit={() => setEditor(rule)}
											onRuns={
												center
													? () => {
															setRunRule(rule.id);
															setTab("runs");
														}
													: undefined
											}
										/>
									))}
								</div>
							)}
						</TabsContent>
						{center && (
							<>
								<TabsContent
									value="runs"
									className="min-h-0 overflow-y-auto p-5"
								>
									<ForkRunHistory
										connectionId={connectionId}
										rules={list}
										initialRule={runRule}
										onNavigate={() => setOpen(false)}
									/>
								</TabsContent>
								<TabsContent
									value="workflows"
									className="min-h-0 overflow-y-auto"
								>
									<ForkJiraStatusMapping
										embedded
										initialProject={workflowProject}
										connectionId={connectionId}
									/>
								</TabsContent>
							</>
						)}
						{v2 && tab !== "workflows" && !(editor && tab === "rules") && (
							<details className="max-h-[42%] shrink-0 overflow-auto border-t bg-muted/15 px-5">
								<summary className="flex cursor-pointer flex-wrap items-center gap-2 py-3 text-xs font-medium">
									<SlidersHorizontal className="size-4" />
									<Trans>Concurrency limits</Trans>
									{center && (
										<span className="ml-auto text-muted-foreground">
											<Trans>Running</Trans> {formatNumber(running)} ·{" "}
											<Trans>Queued</Trans> {formatNumber(queued)}
										</span>
									)}
									<ChevronRight className="size-3.5 in-open:rotate-90" />
								</summary>
								<div className="pb-4">
									<ForkAutomationLimits />
								</div>
							</details>
						)}
					</Tabs>
				</DialogContent>
			</Dialog>
		</>
	);
}
