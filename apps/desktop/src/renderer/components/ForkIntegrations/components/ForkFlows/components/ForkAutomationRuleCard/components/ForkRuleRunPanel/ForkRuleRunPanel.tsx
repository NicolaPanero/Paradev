import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { Input } from "@superset/ui/input";
import { Textarea } from "@superset/ui/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForkConnections } from "../../../../../../hooks/useForkConnections";
import { required } from "../../../../../../utils/required";
import type { ForkListedRule } from "../../../../types";
import { forkFlowErrorText } from "../../../../utils/forkFlowErrorText";
import { ForkAutomationStatus } from "../../../ForkAutomationStatus";

const EXAMPLE_ISSUE = "APP-123";

/** Starts an automation now, on what the user names. */
export function ForkRuleRunPanel({
	rule,
	onStarted,
}: {
	rule: ForkListedRule;
	/** With the run to look at, when the automation is a flow. */
	onStarted: (flowRunId: string | null) => void;
}) {
	const { t } = useLingui();
	const { client, hostUrl } = useForkConnections();
	const cache = useQueryClient();
	const [subject, setSubject] = useState("");
	const [details, setDetails] = useState("");
	const kind = rule.options?.sourceKind ?? "jira";
	const isFlow = !!rule.options?.flow;
	const text = subject.trim();
	const run = useMutation({
		networkMode: "always",
		retry: false,
		mutationFn: (dryRun: boolean) =>
			required(client).forkTasks.automationRunNow.mutate({
				id: rule.id,
				dryRun,
				...(kind === "jira" ? { taskKey: text.toUpperCase() } : {}),
				...(kind === "sentry" ? { reference: text } : {}),
				...(kind === "manual"
					? { title: text, details: details.trim() || undefined }
					: {}),
			}),
		onSuccess: (result) => {
			if (result.dryRun) return;
			setSubject("");
			setDetails("");
			for (const resource of [
				"automations",
				"automation-attempts",
				"flow-runs",
			])
				void cache.invalidateQueries({
					queryKey: ["fork-integrations", hostUrl, resource],
				});
			onStarted(result.flowRunId ?? null);
		},
	});
	const names = kind === "jira" || kind === "sentry" || kind === "manual";
	const prompt = run.data?.dryRun ? run.data : null;
	return (
		<form
			className="space-y-2"
			onSubmit={(event) => {
				event.preventDefault();
				run.mutate(false);
			}}
		>
			{names && (
				<Input
					autoFocus
					required
					maxLength={kind === "manual" ? 300 : 2000}
					aria-label={
						kind === "jira"
							? t({ message: "Issue key" })
							: kind === "sentry"
								? t({ message: "Address or ID of the Sentry error" })
								: t({ message: "What is the problem?" })
					}
					placeholder={
						kind === "jira"
							? EXAMPLE_ISSUE
							: kind === "sentry"
								? t({ message: "Address or ID of the Sentry error" })
								: t({ message: "What is the problem?" })
					}
					value={subject}
					onChange={(event) => {
						run.reset();
						setSubject(event.target.value);
					}}
				/>
			)}
			{kind === "manual" && (
				<Textarea
					className="min-h-20 resize-y"
					aria-label={t({ message: "Details" })}
					placeholder={t({
						message:
							"What happens, where, and what you expected. Paste messages and links here.",
					})}
					value={details}
					onChange={(event) => setDetails(event.target.value)}
				/>
			)}
			<div className="flex gap-2">
				<Button
					type="submit"
					size="xs"
					disabled={run.isPending || (names && !text)}
				>
					<Trans>Start</Trans>
				</Button>
				{!isFlow && (
					<Button
						type="button"
						size="xs"
						variant="outline"
						disabled={run.isPending || (names && !text)}
						onClick={() => run.mutate(true)}
					>
						<Trans>Show the prompt</Trans>
					</Button>
				)}
			</div>
			{run.error && (
				<p role="alert" className="text-xs text-destructive">
					{forkFlowErrorText(run.error.message)}
				</p>
			)}
			{prompt && kind === "jira" && !rule.options?.botId && (
				<p className="text-xs">
					<Trans>Jira status on start</Trans> ·{" "}
					<ForkAutomationStatus
						connectionId={rule.connectionId}
						start={rule.jiraStart}
						issueKey={text.toUpperCase()}
						statusId={prompt.jiraStatus}
					/>
				</p>
			)}
			{prompt && (
				<pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-muted/40 p-2 text-[11px]">
					{prompt.prompt}
				</pre>
			)}
		</form>
	);
}
