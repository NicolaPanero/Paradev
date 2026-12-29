import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { useForkConnections } from "../../../../../../hooks/useForkConnections";
import { required } from "../../../../../../utils/required";
import type { ForkListedRule } from "../../../../types";
import { ForkAutomationStatus } from "../../../ForkAutomationStatus";

const LABELS = {
	start: msg({ message: "Would start" }),
	handled: msg({ message: "Already handled" }),
	baseline: msg({ message: "Recorded on enable, not started" }),
	limit: msg({ message: "Run limit reached" }),
	missed: msg({ message: "Too late, skipped" }),
} as const;

/** What matches now, and what the automation would do with it. */
export function ForkRulePreview({ rule }: { rule: ForkListedRule }) {
	const { i18n } = useLingui();
	const { client, hostUrl } = useForkConnections();
	const preview = useQuery({
		queryKey: ["fork-integrations", hostUrl, "automation-preview", rule.id],
		queryFn: () =>
			required(client).forkTasks.automationPreview.query({ id: rule.id }),
		enabled: !!client,
		retry: false,
	});
	return (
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
						{i18n._(LABELS[item.status])}
					</span>
					<span className="min-w-32 flex-1 break-words">{item.title}</span>
					{item.jiraKey && (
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
	);
}
