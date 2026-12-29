import { Trans } from "@lingui/react/macro";
import { errorMessage } from "@superset/i18n/errors";
import type { ForkConnection } from "@superset/shared/fork-integrations";
import { Label } from "@superset/ui/label";
import { toast } from "@superset/ui/sonner";
import { Switch } from "@superset/ui/switch";
import { useMutation } from "@tanstack/react-query";
import { useId } from "react";
import { useForkConnections } from "../../../../hooks/useForkConnections";
import { required } from "../../../../utils/required";

export function ForkJiraAgentAccess({
	connection,
}: {
	connection: ForkConnection;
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
	return (
		<div className="mt-4 flex items-center justify-between gap-6 rounded-md border p-3">
			<div className="space-y-1">
				<Label htmlFor={id}>
					<Trans>Let agents use Jira</Trans>
				</Label>
				<p className="text-xs text-muted-foreground">
					<Trans>
						When this is on, the agents on this computer can read and change
						issues with this account. When it is off, only the app uses it.
					</Trans>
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
