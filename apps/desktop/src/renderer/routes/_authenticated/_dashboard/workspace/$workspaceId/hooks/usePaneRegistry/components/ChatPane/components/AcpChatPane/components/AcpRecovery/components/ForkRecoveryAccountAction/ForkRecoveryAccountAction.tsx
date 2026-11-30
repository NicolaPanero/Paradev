import { Trans } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@superset/ui/dropdown-menu";
import { useWorkspaceClient, workspaceTrpc } from "@superset/workspace-client";
import { useQuery } from "@tanstack/react-query";
import { LuChevronDown } from "react-icons/lu";
import { useHostUsageQuota } from "renderer/hooks/host-service/useHostUsageQuota";
import { forkAccountLabel } from "renderer/lib/fork-account-label";
import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";

export type RecoveryAccountSelection = {
	accountSelection: string;
	forkAccountRecovery: { sourceSelection: string | null | undefined };
};

export function ForkRecoveryAccountAction({
	agent,
	current,
	workspaceId,
	terminalId,
	onSelect,
}: {
	agent: string | undefined;
	current: string | null | undefined;
	workspaceId: string;
	terminalId: string;
	onSelect: (account: RecoveryAccountSelection) => void;
}) {
	const { hostUrl } = useWorkspaceClient();
	const managed = agent === "codex" || agent === "claude";
	const recovery = workspaceTrpc.agents.quotaRecovery.useQuery(
		{ workspaceId, terminalId, agent },
		{ enabled: managed, retry: false, staleTime: 60_000 },
	);
	const supported = managed && recovery.data?.accountRecovery === true;
	const quota = useHostUsageQuota(supported ? hostUrl : null);
	const options = useQuery({
		queryKey: ["fork-account-options", hostUrl, agent],
		queryFn: () =>
			getHostServiceClientByUrl(hostUrl).agents.accountOptions.query({
				agent: agent ?? "",
				isolated: true,
			}),
		enabled: supported,
		retry: false,
		staleTime: 30_000,
	});
	const choices = (options.data ?? []).flatMap((option) => {
		const selection = option.selection;
		if (
			!selection ||
			selection === current ||
			!option.managed ||
			option.reconnect
		)
			return [];
		const usage = quota.data?.find(
			(row) => row.agent === agent && row.selection === selection,
		);
		if (usage?.status === "signed_out" || usage?.status === "token_expired")
			return [];
		return [
			{
				selection,
				label: forkAccountLabel(option, usage?.email),
				profile: usage?.sourceLabel ?? selection,
			},
		];
	});
	if (!supported || choices.length === 0) return null;

	return (
		<DropdownMenu modal={false}>
			<DropdownMenuTrigger asChild>
				<Button size="sm" variant="outline">
					<Trans>Use another account to continue</Trans>
					<LuChevronDown className="size-3.5" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				className="w-72 max-w-[calc(100vw-2rem)]"
				align="start"
			>
				{choices.map(({ selection, label, profile }) => (
					<DropdownMenuItem
						className="grid min-w-0 gap-0"
						key={selection}
						onSelect={() =>
							onSelect({
								accountSelection: selection,
								forkAccountRecovery: { sourceSelection: current },
							})
						}
					>
						<span className="truncate font-medium" title={label}>
							{label}
						</span>
						<span
							className="truncate text-xs text-muted-foreground"
							title={profile}
						>
							{profile}
						</span>
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
