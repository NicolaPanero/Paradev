import { Trans, useLingui } from "@lingui/react/macro";
import type { ForkJiraStart } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Label } from "@superset/ui/label";
import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";
import { ForkJiraProjectPicker } from "../../../ForkConnectionCard/components/ForkJiraProjectPicker";
import { ForkAutomationStatus } from "../ForkAutomationStatus";

export function ForkAutomationWorkflow({
	connectionId,
	project,
	start,
	onChange,
	manage,
}: {
	connectionId: string;
	project: string;
	start: ForkJiraStart;
	onChange: (start: ForkJiraStart) => void;
	manage: () => void;
}) {
	const { client, hostUrl } = useForkConnections();
	const { t } = useLingui();
	const id = useId();
	const custom = typeof start === "object";
	const projectKey = custom ? start.projectKey : project;
	const target = { connectionId, projectKey };
	const statuses = useQuery({
		queryKey: ["fork-integrations", hostUrl, "jira-statuses", target],
		queryFn: () => required(client).forkTasks.projectStatuses.query(target),
		enabled: !!client && !!projectKey && custom,
		staleTime: 300_000,
		retry: false,
	});
	const select =
		"h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm";
	const chooseProject = (key: string) =>
		onChange({ projectKey: key, statusId: "", statusName: "" });
	return (
		<div className="space-y-2 rounded-lg border p-3">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<Label htmlFor={id}>
					<Trans>Jira status on start</Trans>
				</Label>
				<Button type="button" variant="link" size="xs" onClick={manage}>
					<Trans>Manage workflows</Trans>
				</Button>
			</div>
			<select
				id={id}
				className={select}
				value={custom ? "custom" : start}
				onChange={(e) => {
					const v = e.target.value;
					if (v === "custom") chooseProject(project);
					else onChange(v === "keep" ? "keep" : "inherit");
				}}
			>
				<option value="inherit">
					{t({ message: "Use project workflow" })}
				</option>
				<option value="keep">{t({ message: "Keep unchanged" })}</option>
				<option value="custom">{t({ message: "Specific status" })}</option>
			</select>
			{custom && (
				<>
					<Label htmlFor={`${id}-project`}>
						<Trans>Jira project</Trans>
					</Label>
					<ForkJiraProjectPicker
						id={`${id}-project`}
						connectionId={connectionId}
						value={projectKey}
						onChange={chooseProject}
					/>
					<select
						aria-label={t({ message: "Move task to" })}
						required
						className={select}
						disabled={!projectKey || statuses.isPending || statuses.isError}
						value={start.statusId}
						onChange={(e) => {
							const s = statuses.data?.find((s) => s.id === e.target.value);
							onChange({
								...start,
								statusId: s?.id ?? "",
								statusName: s?.name ?? "",
							});
						}}
					>
						<option value="">{t({ message: "Select status" })}</option>
						{start.statusId &&
							!statuses.data?.some((s) => s.id === start.statusId) && (
								<option value={start.statusId}>{start.statusName}</option>
							)}
						{statuses.data?.map((s) => (
							<option key={s.id} value={s.id}>
								{s.name}
							</option>
						))}
					</select>
					<p className="text-xs text-muted-foreground">
						<Trans>Issues in other projects stay unchanged.</Trans>
					</p>
					{statuses.error && (
						<p role="alert" className="text-xs text-destructive">
							{statuses.error.message}
						</p>
					)}
				</>
			)}
			{start === "inherit" && projectKey && (
				<p className="text-xs text-muted-foreground">
					{projectKey} →{" "}
					<ForkAutomationStatus
						connectionId={connectionId}
						start={start}
						issueKey={projectKey}
					/>
				</p>
			)}
			{start === "inherit" && !projectKey && (
				<p className="text-xs text-muted-foreground">
					<Trans>Each issue uses its Jira project’s workflow.</Trans>
				</p>
			)}
		</div>
	);
}
