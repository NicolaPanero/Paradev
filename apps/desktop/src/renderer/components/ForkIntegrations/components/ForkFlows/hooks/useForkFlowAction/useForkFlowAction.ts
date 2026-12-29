import type { ForkFlowAction } from "@superset/shared/fork-integrations";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";

export interface ForkFlowActionRequest {
	action: ForkFlowAction;
	note?: string;
	ticket?: { summary: string; description: string };
	/** How the service merges the pull request. */
	method?: string;
}

/** Tells the host what the user decided about one run. */
export function useForkFlowAction(runId: string) {
	const { client, hostUrl } = useForkConnections();
	const cache = useQueryClient();
	return useMutation({
		networkMode: "always",
		retry: false,
		mutationFn: (request: ForkFlowActionRequest) =>
			required(client).forkTasks.flowAction.mutate({ runId, ...request }),
		onSettled: () =>
			Promise.all(
				["flow-runs", "automations"].map((resource) =>
					cache.invalidateQueries({
						queryKey: ["fork-integrations", hostUrl, resource],
					}),
				),
			),
	});
}
