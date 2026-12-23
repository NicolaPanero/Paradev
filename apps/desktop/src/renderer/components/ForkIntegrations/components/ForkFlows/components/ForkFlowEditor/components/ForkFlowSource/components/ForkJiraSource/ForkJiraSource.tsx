import { Trans } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { Textarea } from "@superset/ui/textarea";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { useForkConnections } from "../../../../../../../../hooks/useForkConnections";
import { required } from "../../../../../../../../utils/required";
import {
	type ForkJiraTaskFilters,
	forkJiraQuery,
} from "../../../../../../../ForkJiraTasks/fork-jira-query";
import { useForkJiraBoardContext } from "../../../../../../../ForkJiraTasks/hooks/useForkJiraBoardContext";
import { ForkJiraAutomationFilters } from "../../../../../ForkJiraAutomationFilters";
import { ForkField } from "../../../ForkField";

const QUERY_LANGUAGE = "JQL";

/** Chooses the issues with filters, or with JQL. Gives an empty query until Jira answers. */
export function ForkJiraSource({
	connectionId,
	jql,
	initialFilters,
	onChange,
}: {
	connectionId: string;
	jql: string;
	initialFilters?: ForkJiraTaskFilters;
	onChange: (jql: string) => void;
}) {
	const { client, hostUrl } = useForkConnections();
	const id = useId();
	const [filters, setFilters] = useState<ForkJiraTaskFilters>({
		...initialFilters,
		forkJql: undefined,
	});
	const [written, setWritten] = useState(!!jql);
	const board = useForkJiraBoardContext(
		written ? "" : connectionId,
		filters.forkJiraBoard,
		filters.forkJiraProject,
	);
	const projects = useQuery({
		queryKey: ["fork-integrations", hostUrl, "jira-projects", connectionId],
		queryFn: () => required(client).forkTasks.projects.query({ connectionId }),
		enabled: !written && !!client,
		retry: false,
	});
	const boardFilter = board.data?.board?.filterId ?? undefined;
	const isReady =
		projects.isSuccess &&
		!board.isFetching &&
		(!filters.forkJiraBoard || !!boardFilter);
	const generated = isReady
		? forkJiraQuery({
				search: filters.search ?? "",
				scope: filters.forkScope ?? "mine",
				status: filters.forkStatus ?? "open",
				project: filters.forkJiraProject ?? "",
				jql: "",
				projectKeys: projects.data.map((project) => project.key),
				sprint: filters.forkSprint,
				issueType: filters.forkIssueType,
				parent: filters.forkParent,
				boardFilter,
			})
		: "";
	useEffect(() => {
		if (!written) onChange(generated);
	}, [written, generated, onChange]);
	return (
		<div className="space-y-3">
			<div className="flex gap-2">
				<Button
					type="button"
					size="sm"
					variant={written ? "ghost" : "secondary"}
					aria-pressed={!written}
					onClick={() => setWritten(false)}
				>
					<Trans>Filters</Trans>
				</Button>
				<Button
					type="button"
					size="sm"
					variant={written ? "secondary" : "ghost"}
					aria-pressed={written}
					disabled={!written && !isReady}
					onClick={() => setWritten(true)}
				>
					{QUERY_LANGUAGE}
				</Button>
			</div>
			{written ? (
				<ForkField id={`${id}-jql`} label={QUERY_LANGUAGE}>
					<Textarea
						id={`${id}-jql`}
						required
						className="font-mono text-xs"
						value={jql}
						onChange={(event) => onChange(event.target.value)}
					/>
				</ForkField>
			) : (
				<>
					<ForkJiraAutomationFilters
						filters={filters}
						update={(patch) =>
							setFilters((current) => ({ ...current, ...patch }))
						}
						projects={projects.data ?? []}
						context={board}
					/>
					<p className="break-all font-mono text-xs text-muted-foreground">
						{generated}
					</p>
				</>
			)}
			{!written && projects.error && (
				<p role="alert" className="text-xs text-destructive">
					{projects.error.message}
				</p>
			)}
		</div>
	);
}
