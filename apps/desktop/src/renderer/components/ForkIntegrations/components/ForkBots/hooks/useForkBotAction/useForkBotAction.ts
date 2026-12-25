import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { HostServiceClient } from "renderer/lib/host-service-client";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";

/** Asks the host for a change of the bots, then reads them again. */
export function useForkBotAction<Input = void, Result = unknown>(
	act: (api: HostServiceClient["forkTasks"], input: Input) => Promise<Result>,
	onSuccess?: (result: Result, input: Input) => void,
) {
	const { client, hostUrl } = useForkConnections();
	const cache = useQueryClient();
	return useMutation({
		networkMode: "always",
		retry: false,
		mutationFn: (input: Input) => act(required(client).forkTasks, input),
		onSuccess,
		onSettled: () =>
			Promise.all(
				["bots", "automations"].map((resource) =>
					cache.invalidateQueries({
						queryKey: ["fork-integrations", hostUrl, resource],
					}),
				),
			),
	});
}
