import { useQuery } from "@tanstack/react-query";
import { required } from "../../utils/required";
import { useForkConnections } from "../useForkConnections";

export const FORK_FLOWS_VERSION = 12;

/** The runs of every flow on this computer: the open ones, then the latest closed ones. */
export function useForkFlowRuns({
	every = 15_000,
	inBackground = false,
}: {
	every?: number;
	/** Keeps reading while the window is hidden. */
	inBackground?: boolean;
} = {}) {
	const { client, hostUrl, data } = useForkConnections();
	const supported = (data?.version ?? 0) >= FORK_FLOWS_VERSION;
	const runs = useQuery({
		queryKey: ["fork-integrations", hostUrl, "flow-runs"],
		queryFn: () => required(client).forkTasks.flowRuns.query(),
		enabled: !!client && supported,
		refetchInterval: every,
		refetchIntervalInBackground: inBackground,
		retry: false,
		networkMode: "always",
	});
	return { ...runs, supported };
}
