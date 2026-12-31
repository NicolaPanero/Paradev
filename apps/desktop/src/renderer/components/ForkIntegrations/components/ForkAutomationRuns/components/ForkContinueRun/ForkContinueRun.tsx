import { Trans, useLingui } from "@lingui/react/macro";
import {
	forkFlowConfigOf,
	forkNewDraft,
	forkReviewerFor,
} from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";
import { useForkFlowAgents } from "../../../ForkFlows/hooks/useForkFlowAgents";
import { useForkFlowLanguage } from "../../../ForkFlows/hooks/useForkFlowLanguage";
import { useForkFlowRules } from "../../../ForkFlows/hooks/useForkFlowRules";
import { forkFlowErrorText } from "../../../ForkFlows/utils/forkFlowErrorText";

/** Goes on with a finished run as a flow, which asks before it changes the code. */
export function ForkContinueRun({
	attemptId,
	ruleId,
}: {
	attemptId: string;
	ruleId: string;
}) {
	const { t } = useLingui();
	const { client, hostUrl } = useForkConnections();
	const { reviewers } = useForkFlowAgents();
	const language = useForkFlowLanguage();
	const rules = useForkFlowRules();
	const cache = useQueryClient();
	const navigate = useNavigate();
	const adopt = useMutation({
		networkMode: "always",
		retry: false,
		mutationFn: () => {
			const author = rules.data?.find(({ id }) => id === ruleId)?.agent ?? "";
			const draft = forkNewDraft("jira", {
				hasJira: false,
				reviewAgent: forkReviewerFor(reviewers, author),
			});
			return required(client).forkTasks.flowAdopt.mutate({
				attemptId,
				config: forkFlowConfigOf(
					{ ...draft, steps: required(draft.steps) },
					language,
				),
			});
		},
		onSuccess: ({ runId }) => {
			for (const resource of [
				"flow-runs",
				"automations",
				"automation-attempts",
			])
				void cache.invalidateQueries({
					queryKey: ["fork-integrations", hostUrl, resource],
				});
			void navigate({ to: "/flows", search: { run: runId } });
		},
	});
	return (
		<>
			<Button
				size="xs"
				variant="outline"
				disabled={adopt.isPending}
				title={t({
					message:
						"Shows you the result and asks before it changes the code. Then it goes on up to the pull request.",
				})}
				onClick={() => adopt.mutate()}
			>
				<Trans>Continue as a flow</Trans>
			</Button>
			{adopt.error && (
				<p role="alert" className="basis-full text-xs text-destructive">
					{forkFlowErrorText(adopt.error)}
				</p>
			)}
		</>
	);
}
