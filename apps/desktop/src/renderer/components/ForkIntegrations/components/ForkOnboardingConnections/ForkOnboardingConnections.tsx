import { Trans } from "@lingui/react/macro";
import { FORK_PROVIDERS } from "@superset/shared/fork-integrations";
import type { ReactNode } from "react";
import { ForkIntegrations } from "../../ForkIntegrations";
import { useForkConnections } from "../../hooks/useForkConnections";

const FIRST_PROVIDERS = FORK_PROVIDERS.filter(
	(provider) => provider !== "sentry",
);

export function ForkOnboardingConnections({
	fallback,
}: {
	fallback: ReactNode;
}) {
	const { data, isError } = useForkConnections();
	if (!data && !isError)
		return (
			<p className="text-sm text-muted-foreground">
				<Trans>Loading...</Trans>
			</p>
		);
	return (
		<div className="space-y-5">
			<div className="space-y-1.5 text-sm">
				<p className="font-medium">
					<Trans>Repository access is separate from Paradev++ sign-in.</Trans>
				</p>
				<p className="text-xs text-muted-foreground">
					<Trans>
						Connect GitHub here to access its repositories and pull requests on
						this computer. You can continue without it when using local folders
						or another Git provider.
					</Trans>
				</p>
			</div>
			{isError ? fallback : <ForkIntegrations providers={FIRST_PROVIDERS} />}
			<p className="text-xs text-muted-foreground">
				<Trans>
					You can configure these connections later in Fork Settings.
				</Trans>
			</p>
		</div>
	);
}
