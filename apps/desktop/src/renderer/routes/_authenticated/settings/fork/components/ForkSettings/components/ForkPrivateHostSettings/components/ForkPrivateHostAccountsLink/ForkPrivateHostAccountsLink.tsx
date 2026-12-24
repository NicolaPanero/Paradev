import { Trans } from "@lingui/react/macro";
import { Button } from "@superset/ui/button";
import { Link } from "@tanstack/react-router";
import { useHostWorkspaces } from "renderer/routes/_authenticated/providers/HostWorkspacesProvider";

export function ForkPrivateHostAccountsLink({ hostId }: { hostId: string }) {
	const { workspaces } = useHostWorkspaces();
	const workspace = workspaces.find(
		(row) => row.hostId === hostId && row.hostReachable,
	);
	if (!workspace)
		return (
			<p className="text-xs text-muted-foreground">
				<Trans>
					Open a repository on the host to add its Claude Code and Codex
					accounts.
				</Trans>
			</p>
		);
	return (
		<Button variant="outline" size="sm" asChild>
			<Link
				to="/settings/local-agent-accounts"
				search={{ workspaceId: workspace.id }}
			>
				<Trans>Manage agent accounts</Trans>
			</Link>
		</Button>
	);
}
