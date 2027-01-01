import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";

export interface ForkAutoCompactTarget {
	hostUrl?: string | null;
	agent?: string | null;
	accountSelection?: string | null;
	model?: string | null;
	/** The open chat, which knows its own threshold. */
	terminalId?: string | null;
}

export function useForkAutoCompact(
	target: ForkAutoCompactTarget | undefined,
	open: boolean,
) {
	const { hostUrl, agent, accountSelection, model, terminalId } = target ?? {};
	const queryClient = useQueryClient();
	const key = ["fork-auto-compact", hostUrl, agent];
	const queryKey = [
		...key,
		accountSelection === undefined ? "configured" : accountSelection,
	];
	const setting = useQuery({
		queryKey,
		enabled: open && Boolean(hostUrl && agent && agent !== "none"),
		retry: false,
		queryFn: () =>
			hostUrl && agent
				? getHostServiceClientByUrl(hostUrl).agents.autoCompact.query({
						agent,
						accountSelection,
					})
				: null,
	});
	const unknownDefault =
		setting.data?.unit === "tokens" &&
		setting.data.value === null &&
		setting.data.configured === null;
	const threshold = useQuery({
		queryKey: [
			"fork-auto-compact-threshold",
			hostUrl,
			agent,
			accountSelection ?? null,
			model ?? null,
			terminalId ?? null,
		],
		enabled: open && unknownDefault,
		staleTime: 0,
		retry: false,
		queryFn: () =>
			hostUrl && agent
				? getHostServiceClientByUrl(hostUrl).agents.autoCompactThreshold.query({
						agent,
						accountSelection,
						model,
						terminalId,
					})
				: null,
	});
	const mutation = useMutation({
		scope: { id: JSON.stringify(key) },
		mutationFn: (value: number | null) => {
			if (!hostUrl || !agent) throw new Error("agent_config_unavailable");
			return getHostServiceClientByUrl(hostUrl).agents.setAutoCompact.mutate({
				agent,
				value,
			});
		},
		onSuccess: async (value) => {
			await queryClient.cancelQueries({ queryKey: key });
			queryClient.setQueriesData<NonNullable<typeof setting.data>>(
				{ queryKey: key },
				(current) => (current ? { ...current, value } : current),
			);
		},
	});
	return {
		setting: setting.data && {
			...setting.data,
			configured: setting.data.configured ?? threshold.data ?? null,
		},
		mutation,
	};
}
