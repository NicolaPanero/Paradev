import { Trans } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { electronTrpc } from "renderer/lib/electron-trpc";
import { getHostServiceClientByUrl } from "renderer/lib/host-service-client";
import { privateHostAgents } from "./utils/privateHostAgents";

const HOUR = 60 * 60 * 1000;

interface ForkPrivateHostVersionsProps {
	url: string;
	release: string | null;
	agents: { claude: string | null; codex: string | null };
}

export function ForkPrivateHostVersions({
	url,
	release,
	agents,
}: ForkPrivateHostVersionsProps) {
	const version = electronTrpc.forkPrivateHost.latestRelease.useQuery(
		undefined,
		{ retry: false, staleTime: HOUR },
	).data;
	const checked = useQuery({
		queryKey: ["fork-agent-cli", url],
		queryFn: () => getHostServiceClientByUrl(url).forkAgentCli.status.query(),
		retry: false,
		staleTime: HOUR,
	}).data;
	const rows = privateHostAgents(agents, checked?.agents);
	const outdated = Boolean(release && version && release !== version);
	return (
		<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
			<dt className="text-muted-foreground">
				<Trans>Host release</Trans>
			</dt>
			<dd className="min-w-0 break-all">
				{release ?? (
					<Trans>Not reported. Update the host to see its versions.</Trans>
				)}
				{outdated && (
					<span className="block text-yellow-700 dark:text-yellow-400">
						<Trans>{version} is available. Update it on the host.</Trans>
					</span>
				)}
			</dd>
			{rows.map(({ id, label, installed, latest: version, command }) => (
				<div key={id} className="contents">
					<dt className="text-muted-foreground">{label}</dt>
					<dd className="min-w-0">
						{installed ?? <Trans>Not found</Trans>}
						{version && (
							<span className="block text-yellow-700 dark:text-yellow-400">
								<Trans>{version} is available. Update it on the host.</Trans>
								{command && (
									<code className="block break-all text-muted-foreground">
										{command}
									</code>
								)}
							</span>
						)}
					</dd>
				</div>
			))}
		</dl>
	);
}
