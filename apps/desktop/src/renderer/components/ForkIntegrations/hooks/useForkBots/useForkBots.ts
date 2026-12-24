import { useQuery } from "@tanstack/react-query";
import { required } from "../../utils/required";
import { useForkConnections } from "../useForkConnections";

export const FORK_BOTS_VERSION = 13;

/** The bots of this computer, with what each of them does now. */
export function useForkBots({
	every = 15_000,
	inBackground = false,
}: {
	every?: number;
	/** Keeps reading while the window is hidden. */
	inBackground?: boolean;
} = {}) {
	const { client, hostUrl, data } = useForkConnections();
	const supported = (data?.version ?? 0) >= FORK_BOTS_VERSION;
	const bots = useQuery({
		queryKey: ["fork-integrations", hostUrl, "bots"],
		queryFn: () => required(client).forkTasks.botList.query(),
		enabled: !!client && supported,
		refetchInterval: every,
		refetchIntervalInBackground: inBackground,
		retry: false,
		networkMode: "always",
	});
	return { ...bots, supported };
}
