import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { useNavigate } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { LuZap } from "react-icons/lu";
import { useForkConnections } from "../../hooks/useForkConnections";
import { FORK_FLOWS_VERSION } from "../../hooks/useForkFlowRuns";
import type { ForkJiraTaskFilters } from "../ForkJiraTasks/fork-jira-query";

/** Opens the flows: from a Jira search a new one, from the settings all of them. */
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
	const navigate = useNavigate();
	const { data } = useForkConnections();
	if ((data?.version ?? 0) < FORK_FLOWS_VERSION || !connectionId) return null;
	if (fromSettings)
		return (
			<Button
				size="sm"
				variant="outline"
				className="mt-4 h-auto w-full justify-start gap-2 p-3"
				onClick={() =>
					void navigate({
						to: "/flows",
						search: { tab: "settings", forkConnection: connectionId },
					})
				}
			>
				<LuZap className="size-3.5" />
				<span className="min-w-0 whitespace-normal text-left">
					<Trans>Flows and Jira statuses</Trans>
				</span>
				<ChevronRight className="ml-auto size-4" />
			</Button>
		);
	return (
		<Button
			size="sm"
			variant="ghost"
			className="h-8 gap-1.5 px-2 text-xs"
			title={t({ message: "Start a flow from this search" })}
			aria-label={t({ message: "Start a flow from this search" })}
			onClick={() =>
				void navigate({
					to: "/flows",
					search: {
						...initialFilters,
						edit: "new",
						start: "jira",
						forkConnection: connectionId,
						forkTask: undefined,
						forkJql: initialFilters.forkJql && jql,
					},
				})
			}
		>
			<LuZap className="size-3.5" />
			<span className="hidden @3xl:inline">
				<Trans>New flow</Trans>
			</span>
		</Button>
	);
}
