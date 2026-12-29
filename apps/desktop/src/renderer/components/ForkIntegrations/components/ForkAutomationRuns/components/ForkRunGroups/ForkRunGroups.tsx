import { Trans } from "@lingui/react/macro";
import { SpinningIcon } from "@superset/ui/atoms/SpinningIcon";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";
import { ForkRunSection } from "../../../ForkRunSection";
import { ForkAutomationRuns } from "../../ForkAutomationRuns";

const GROUPS = [
	{
		title: <Trans>Agents waiting for you</Trans>,
		states: ["waiting_input"],
		tone: "bg-warning",
	},
	{
		title: <Trans>Runs to check</Trans>,
		states: ["failed", "unknown", "agent_done"],
		tone: "bg-primary",
	},
	{
		title: <Trans>Runs in progress</Trans>,
		states: ["queued", "launching", "running", "verifying"],
		tone: "bg-success",
	},
];

/** The open runs of the automations that run an agent once. */
export function ForkRunGroups({ empty }: { empty: ReactNode }) {
	const { client, hostUrl, data } = useForkConnections();
	const supported = (data?.version ?? 0) >= 9;
	const attempts = useQuery({
		queryKey: ["fork-integrations", hostUrl, "automation-attempts", undefined],
		queryFn: () => required(client).forkTasks.automationAttempts.query({}),
		enabled: !!client && supported,
		refetchInterval: 10_000,
		retry: false,
		networkMode: "always",
	});
	if (attempts.error)
		return (
			<p role="alert" className="break-words text-xs text-destructive">
				{attempts.error.message}
			</p>
		);
	if (attempts.isPending)
		return (
			<p className="flex items-center gap-2 text-sm text-muted-foreground">
				<SpinningIcon icon={Loader2} className="size-4 animate-spin" />
				<Trans>Loading...</Trans>
			</p>
		);
	const groups = GROUPS.map((group) => ({
		...group,
		count: attempts.data.filter(({ state }) => group.states.includes(state))
			.length,
	})).filter(({ count }) => count > 0);
	if (groups.length === 0) return empty;
	return groups.map(({ title, tone, states, count }) => (
		<ForkRunSection key={states[0]} title={title} tone={tone} count={count}>
			<ForkAutomationRuns states={states} limit={20} wrapTitles />
		</ForkRunSection>
	));
}
