import { useQuery } from "@tanstack/react-query";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";

const EVERY_MS = 5000;

/** One bot with its latest events and work, read often while its page is open. */
export function useForkBot(id: string) {
	const { client, hostUrl } = useForkConnections();
	return useQuery({
		queryKey: ["fork-integrations", hostUrl, "bots", id],
		queryFn: () => required(client).forkTasks.botGet.query({ id }),
		enabled: !!client,
		refetchInterval: EVERY_MS,
		retry: false,
		networkMode: "always",
	});
}
