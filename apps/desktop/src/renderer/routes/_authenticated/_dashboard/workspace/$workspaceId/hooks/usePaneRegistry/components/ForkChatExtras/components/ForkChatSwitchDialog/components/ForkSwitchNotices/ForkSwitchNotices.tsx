import { Trans } from "@lingui/react/macro";

/** What else happens to a chat that a switch replaces. */
export function ForkSwitchNotices({
	backgroundWork,
	queuedMessages,
}: {
	backgroundWork: boolean;
	queuedMessages: boolean;
}) {
	if (!backgroundWork && !queuedMessages) return null;
	return (
		<div className="flex flex-col gap-1 text-muted-foreground text-xs">
			{backgroundWork && (
				<p>
					<Trans>
						The agent still works in the background. This work stops when you
						switch.
					</Trans>
				</p>
			)}
			{queuedMessages && (
				<p>
					<Trans>The queued messages go to the new agent.</Trans>
				</p>
			)}
		</div>
	);
}
