import { acpHarnessForPreset } from "@superset/chat/core";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useAgentChoices } from "renderer/hooks/useAgentChoices";
import { useAgentLaunchPreferences } from "renderer/hooks/useAgentLaunchPreferences";
import { AGENT_STORAGE_KEY } from "renderer/routes/_authenticated/components/DashboardNewWorkspaceModal/components/DashboardNewWorkspaceForm/PromptGroup/types";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";

/** The agents of this computer that a flow can use: those that can chat. */
export function useForkFlowAgents() {
	const { client, data, hostUrl } = useForkConnections();
	const { agents: all, isFetched } = useAgentChoices(hostUrl);
	const agents = useMemo(
		() =>
			all.filter(
				({ launchPresetId }) =>
					!!launchPresetId && !!acpHarnessForPreset(launchPresetId),
			),
		[all],
	);
	const first = agents[0]?.id ?? "";
	const { selectedAgent } = useAgentLaunchPreferences({
		agentStorageKey: AGENT_STORAGE_KEY,
		defaultAgent: first,
		fallbackAgent: first,
		validAgents: agents.map(({ id }) => id),
		agentsReady: isFetched,
	});
	const { data: ready } = useQuery({
		queryKey: ["fork-integrations", hostUrl, "flow-reviewers"],
		queryFn: () => required(client).forkTasks.flowReviewers.query(),
		enabled: !!client && (data?.version ?? 0) >= 16,
		networkMode: "always",
		retry: false,
	});
	const reviewers = useMemo(
		() => agents.filter(({ id }) => !ready || ready.includes(id)),
		[agents, ready],
	);
	return { reviewers, preferred: isFetched ? selectedAgent : "" };
}
