import { useQuery } from "@tanstack/react-query";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { FORK_FLOWS_VERSION } from "../../../../hooks/useForkFlowRuns";
import { required } from "../../../../utils/required";

/** Every automation of this computer: the flows and those of a single run. */
export function useForkFlowRules() {
	const { client, hostUrl, data } = useForkConnections();
	return useQuery({
		queryKey: ["fork-integrations", hostUrl, "automations"],
		queryFn: () => required(client).forkTasks.automationList.query({}),
		enabled: !!client && (data?.version ?? 0) >= FORK_FLOWS_VERSION,
		refetchInterval: 15_000,
		retry: false,
		networkMode: "always",
	});
}
