import { Trans } from "@lingui/react/macro";
import { errorMessage } from "@superset/i18n/errors";
import {
	FORK_PROVIDER_DEFINITIONS,
	type ForkConnection,
} from "@superset/shared/fork-integrations";
import { Label } from "@superset/ui/label";
import { toast } from "@superset/ui/sonner";
import { Switch } from "@superset/ui/switch";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useId } from "react";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";

const PULL_REQUESTS = (
	<Trans>
		When this is on, the agents on this computer can read and write pull
		requests with this account. They cannot approve or merge them.
	</Trans>
);
const DESCRIPTIONS: Record<ForkConnection["provider"], ReactNode> = {
	jira: (
		<Trans>
			When this is on, the agents on this computer can read and change issues
			with this account. When it is off, only the app uses it.
		</Trans>
	),
	github: PULL_REQUESTS,
	bitbucket: PULL_REQUESTS,
	sentry: (
		<Trans>
			When this is on, the agents on this computer can read errors with this
			account. When it is off, only the app uses it.
		</Trans>
	),
};

export function ForkAgentAccess({
	connection,
	hostVersion,
}: {
	connection: ForkConnection;
	hostVersion: number;
}) {
	const { client, refresh } = useForkConnections();
	const id = useId();
	const save = useMutation({
		networkMode: "always",
		retry: false,
		mutationFn: (enabled: boolean) =>
			required(client).forkConnections.setAgentAccess.mutate({
				id: connection.id,
				enabled,
			}),
		onError: (error) => toast.error(errorMessage(error)),
		onSettled: () => refresh(),
	});
	const { name } = FORK_PROVIDER_DEFINITIONS[connection.provider];
	const isSupported = hostVersion >= (connection.provider === "jira" ? 15 : 16);
	// Agents already have the login of the `gh` command.
	if (!isSupported || !connection.enabled || connection.mode === "system")
		return null;
	return (
		<div className="mt-4 flex items-center justify-between gap-6 rounded-md border p-3">
			<div className="space-y-1">
				<Label htmlFor={id}>
					<Trans>Let agents use {name}</Trans>
				</Label>
				<p className="text-xs text-muted-foreground">
					{DESCRIPTIONS[connection.provider]}
				</p>
			</div>
			<Switch
				id={id}
				checked={save.isPending ? save.variables : !!connection.agentAccess}
				disabled={save.isPending}
				onCheckedChange={(enabled) => save.mutate(enabled)}
			/>
		</div>
	);
}
