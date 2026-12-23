import { Trans } from "@lingui/react/macro";
import {
	FORK_JIRA_KEEP,
	type ForkJiraStart,
} from "@superset/shared/fork-integrations";
import { useQuery } from "@tanstack/react-query";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";

export function ForkAutomationStatus({
	start,
	connectionId,
	issueKey,
	statusId,
}: {
	start: ForkJiraStart;
	connectionId: string;
	issueKey?: string;
	statusId?: string | null;
}) {
	const { client, hostUrl } = useForkConnections();
	const projectKey = issueKey?.split("-")[0] ?? "";
	const target = { connectionId, projectKey };
	const workflow = useQuery({
		queryKey: ["fork-integrations", hostUrl, "jira-workflow", target],
		queryFn: () => required(client).forkTasks.workflow.query(target),
		enabled:
			!!client && !!projectKey && start === "inherit" && statusId === undefined,
		retry: false,
		staleTime: 15000,
	});
	const resolved =
		statusId === undefined ? workflow.data?.automation : statusId;
	const statuses = useQuery({
		queryKey: ["fork-integrations", hostUrl, "jira-statuses", target],
		queryFn: () => required(client).forkTasks.projectStatuses.query(target),
		enabled:
			!!client &&
			!!projectKey &&
			!!resolved &&
			resolved !== FORK_JIRA_KEEP &&
			start === "inherit",
		staleTime: 300_000,
		retry: false,
	});
	if (
		resolved === FORK_JIRA_KEEP ||
		start === "keep" ||
		(typeof start === "object" && projectKey && projectKey !== start.projectKey)
	)
		return <Trans>Keep unchanged</Trans>;
	if (typeof start === "object")
		return (
			<>
				{start.projectKey} → {start.statusName}
			</>
		);
	if (workflow.isLoading) return <Trans>Loading...</Trans>;
	if (workflow.error) return <span role="alert">{workflow.error.message}</span>;
	if (resolved === null)
		return (
			<>
				<Trans>Automatic</Trans> → <Trans>In progress</Trans>
			</>
		);
	if (resolved)
		return (
			<>{statuses.data?.find((s) => s.id === resolved)?.name ?? resolved}</>
		);
	return <Trans>Use project workflow</Trans>;
}
