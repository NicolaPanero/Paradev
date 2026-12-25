import { Trans, useLingui } from "@lingui/react/macro";
import { formatNumber } from "@superset/i18n/format";
import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { Button } from "@superset/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@superset/ui/tabs";
import { useNavigate } from "@tanstack/react-router";
import { Loader2, Plus, Workflow } from "lucide-react";
import type { ReactNode } from "react";
import { useForkConnections } from "../../hooks/useForkConnections";
import { useForkFlowRuns } from "../../hooks/useForkFlowRuns";
import { ForkAutomationRuleCard } from "./components/ForkAutomationRuleCard";
import { ForkFlowActivity } from "./components/ForkFlowActivity";
import {
	ForkFlowEditor,
	type ForkFlowOrigin,
} from "./components/ForkFlowEditor";
import { ForkFlowHistory } from "./components/ForkFlowHistory";
import { ForkFlowSettings } from "./components/ForkFlowSettings";
import { useForkFlowRules } from "./hooks/useForkFlowRules";
import { forkFlowNeedsUser } from "./utils/forkFlowAlert";
import type { ForkFlowsSearch, ForkFlowsTab } from "./utils/forkFlowsSearch";

/** The page of the flows: what they do now, how they are made, what they did. */
export function ForkFlows({ search }: { search: ForkFlowsSearch }) {
	const { t } = useLingui();
	const navigate = useNavigate();
	const connections = useForkConnections();
	const runs = useForkFlowRuns();
	const rules = useForkFlowRules();
	const go = (next: ForkFlowsSearch) =>
		void navigate({ to: "/flows", search: next });
	const list = rules.data ?? [];
	const isEmpty =
		rules.isSuccess &&
		list.length === 0 &&
		runs.data?.length === 0 &&
		!search.tab;
	const editing =
		search.edit === "new" || isEmpty
			? "new"
			: list.find((rule) => rule.id === search.edit);
	const origin: ForkFlowOrigin | undefined = search.start && {
		kind: search.start,
		connectionId: search.forkConnection,
		jql: search.forkJql,
		filters: search,
	};
	const waiting = (runs.data ?? []).filter(forkFlowNeedsUser).length;
	const error = connections.error ?? rules.error ?? runs.error;
	/** Goes to the page of the bot, where its runs are. False without a bot. */
	const openBot = (bot: string | null | undefined): boolean => {
		if (bot) void navigate({ to: "/bots", search: { bot } });
		return !!bot;
	};
	const showRuns = (id: string) => {
		const rule = list.find((item) => item.id === id);
		if (openBot(rule?.options?.botId)) return;
		const open = runs.data?.find(
			(run) =>
				run.ruleId === id && run.state !== "done" && run.state !== "discarded",
		);
		go(
			rule?.options?.flow && open
				? { run: open.id }
				: { tab: "history", rule: id },
		);
	};
	const tab = (value: ForkFlowsTab, children: ReactNode) => (
		<TabsContent value={value} className="pt-4">
			{children}
		</TabsContent>
	);
	return (
		<div className="@container/flows relative h-full w-full min-w-0 flex-1 overflow-y-auto">
			<div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-5 @min-[720px]/flows:px-7 @min-[720px]/flows:py-7">
				<header className="flex flex-wrap items-center gap-3">
					<span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-primary/15 bg-primary/5 text-primary">
						<Workflow className="size-5" aria-hidden />
					</span>
					<div className="min-w-0 flex-1">
						<h1 className="text-2xl font-semibold tracking-tight">
							{editing === "new" ? (
								<Trans>New flow</Trans>
							) : editing ? (
								editing.name
							) : (
								<Trans>Flows</Trans>
							)}
						</h1>
						<p className="mt-1 text-sm text-muted-foreground">
							<Trans>
								From an error or a request to its pull request, with you in
								control.
							</Trans>
						</p>
					</div>
					{runs.supported && !editing && (
						<Button size="sm" onClick={() => go({ edit: "new" })}>
							<Plus className="size-4" aria-hidden />
							<Trans>New flow</Trans>
						</Button>
					)}
				</header>
				{error && (
					<p role="alert" className="break-words text-sm text-destructive">
						{error.message}
					</p>
				)}
				{!connections.data ? (
					!error && (
						<p className="flex items-center gap-2 text-sm text-muted-foreground">
							<SpinningIcon icon={Loader2} className="size-4 animate-spin" />
							<Trans>Loading...</Trans>
						</p>
					)
				) : !runs.supported ? (
					<p className="text-sm text-muted-foreground">
						<Trans>Update the host on this computer to use flows.</Trans>
					</p>
				) : editing ? (
					<ForkFlowEditor
						key={editing === "new" ? `new:${search.start}` : editing.id}
						rule={editing === "new" ? undefined : editing}
						origin={origin}
						botId={search.bot}
						onClose={() => {
							if (!openBot(search.bot)) go({ tab: "flows" });
						}}
						onSaved={(id, kind) => {
							if (!openBot(search.bot))
								go({
									tab: "flows",
									...(kind === "manual" ? { rule: id } : {}),
								});
						}}
					/>
				) : (
					<Tabs
						value={search.tab ?? "activity"}
						onValueChange={(value) => go({ tab: value as ForkFlowsTab })}
					>
						<TabsList aria-label={t({ message: "Flows" })}>
							<TabsTrigger value="activity">
								<Trans>Activity</Trans>
								{waiting > 0 && (
									<span className="rounded-full bg-primary/15 px-1.5 text-[11px] tabular-nums text-primary">
										{formatNumber(waiting)}
									</span>
								)}
							</TabsTrigger>
							<TabsTrigger value="flows">
								<Trans>Your flows</Trans>
							</TabsTrigger>
							<TabsTrigger value="history">
								<Trans>History</Trans>
							</TabsTrigger>
							<TabsTrigger value="settings">
								<Trans>Settings</Trans>
							</TabsTrigger>
						</TabsList>
						{tab(
							"activity",
							runs.data && (
								<ForkFlowActivity runs={runs.data} highlighted={search.run} />
							),
						)}
						{tab(
							"flows",
							<div className="space-y-4">
								{list.map((rule) => (
									<ForkAutomationRuleCard
										key={rule.id}
										rule={rule}
										initialPanel={search.rule === rule.id ? "run" : null}
										onEdit={() => go({ edit: rule.id })}
										onRuns={() => showRuns(rule.id)}
										onStarted={(run) => {
											if (!openBot(rule.options?.botId))
												go(run ? { run } : { tab: "history", rule: rule.id });
										}}
									/>
								))}
								{rules.isSuccess && list.length === 0 && (
									<p className="rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">
										<Trans>No flows yet.</Trans>
									</p>
								)}
							</div>,
						)}
						{tab(
							"history",
							<ForkFlowHistory
								runs={runs.data ?? []}
								rules={list}
								rule={search.rule}
							/>,
						)}
						{tab(
							"settings",
							<ForkFlowSettings
								connection={search.forkConnection}
								project={search.forkJiraProject}
							/>,
						)}
					</Tabs>
				)}
			</div>
		</div>
	);
}
