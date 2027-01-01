import { Trans } from "@lingui/react/macro";
import { FORK_PROVIDER_DEFINITIONS } from "@superset/shared/fork-integrations";
import { Button } from "@superset/ui/button";
import { Link } from "@tanstack/react-router";
import { FORK_CONNECTIONS_SETTINGS } from "../../../../../../../../constants";
import { ForkProviderIcon } from "../../../../../../../ForkProviderIcon";

/** Shown in place of the filters when the service has no account yet. */
export function ForkConnectFirst({
	provider,
}: {
	provider: "sentry" | "jira";
}) {
	const { name } = FORK_PROVIDER_DEFINITIONS[provider];
	return (
		<div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4">
			<ForkProviderIcon provider={provider} className="size-5" />
			<p className="min-w-48 flex-1 text-sm">
				<Trans>Connect {name} first. You need to do it only once.</Trans>
			</p>
			<Button asChild size="sm" variant="outline">
				<Link {...FORK_CONNECTIONS_SETTINGS}>
					<Trans>Open Fork Settings</Trans>
				</Link>
			</Button>
		</div>
	);
}
